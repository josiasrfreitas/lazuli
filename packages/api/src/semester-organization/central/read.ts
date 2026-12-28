import { saoPauloDateOnly } from "@lazuli/domain";
import { readFormationAcademics, type FormationAcademics } from "@lazuli/db/formation";
import { roomsFor, physicalSeats, summarizeRooms, type Summary, type Room } from "./rooms.js";
import { placementsFor, lastStages, type Row } from "./placements.js";
import { peopleFor, type Person, type Recorded } from "./people.js";
import { enrolledOn } from "@lazuli/db/enrollment-on";
import { renewalFinance } from "../../finance/index.js";
import { visibleNotes } from "../../notes/scope.js";
import { holdsCapability } from "../../trpc/rbac.js";
import { notFound } from "../../trpc/errors.js";
import { dateOnly, type OrganizationContext } from "../data.js";
import { endedPlacements } from "../membership.js";
import { criteria, defaults } from "./contracts.js";

type Context = OrganizationContext;

type Source = { id: string; name: string; startDate: Date; endDate: Date };
type Enrollment = {
  studentId: string;
  classId: string;
  student: { fullName: string; status: string; birthDate: Date | null };
  class: { status: string };
  progressRecords: { id: string }[];
};
type Roster = {
  source: Source;
  initial: Enrollment[];
  current: Enrollment[];
  interim: Pick<Enrollment, "studentId" | "classId">[];
};
export type Board = {
  semester: { id: string; name: string; start: string; end: string };
  today: string;
  source: Source | null;
  settings: { version: number; minimum: number; criteria: typeof defaults };
  rooms: Summary[];
  people: Person[];
  unprepared: {
    studentId: string;
    name: string;
    classId: string;
    birthDate: string | null;
    /** Preparing would bring them; otherwise `leftOut` says why not. */
    preparable: boolean;
    reason: string;
  }[];
  roster: Roster | null;
  missing: number;
  evaluated: number;
  hasAcademicData: boolean;
};
async function population(
  ctx: Context,
  { start, today }: { start: Date; today: Date },
): Promise<Roster | null> {
  const source = await ctx.database.period.findFirst({
    where: { startDate: { lt: start }, deletedAt: null },
    orderBy: { startDate: "desc" },
    select: { id: true, name: true, startDate: true, endDate: true },
  });
  if (!source || source.startDate > today) return null;
  const where = { class: { semesterId: source.id, deletedAt: null }, student: { deletedAt: null } };
  const at = async (day: Date): Promise<Enrollment[]> =>
    ctx.database.enrollment.findMany({
      where: {
        ...enrolledOn(day),
        class: where.class,
        student: where.student,
        AND: [{ OR: [{ exitReason: null }, { exitReason: { not: "CORRECTION" } }] }],
      },
      select: {
        studentId: true,
        classId: true,
        student: { select: { fullName: true, status: true, birthDate: true } },
        class: { select: { status: true } },
        progressRecords: {
          where: { deletedAt: null, endDate: null },
          select: { id: true },
          take: 1,
        },
      },
    });
  const initial = await at(source.startDate);
  const current = await at(today);
  const interim = await ctx.database.enrollment.findMany({
    where: {
      ...where,
      deletedAt: null,
      entryDate: { gt: source.startDate, lte: today },
      exitDate: { lte: today },
      OR: [{ exitReason: null }, { exitReason: { not: "CORRECTION" } }],
    },
    select: { studentId: true, classId: true },
  });
  return { source, initial, current, interim };
}

async function noteCounts(
  { database: db, staffUser }: Context,
  { rooms, studentIds }: { rooms: Room[]; studentIds: string[] },
): Promise<Map<string | null, number>> {
  const notes = await db.note.groupBy({
    by: ["studentId", "planId", "classId"],
    where: {
      AND: [
        visibleNotes(staffUser),
        {
          OR: [
            { studentId: { in: studentIds } },
            { planId: { in: rooms.map((row) => row.id) } },
            { classId: { in: rooms.flatMap((row) => (row.classId ? [row.classId] : [])) } },
          ],
        },
      ],
    },
    _count: true,
  });
  return new Map(notes.map((note) => [note.studentId ?? note.planId ?? note.classId, note._count]));
}
async function semesterSettings(
  { database: db }: Context,
  semesterId: string,
): Promise<{ target: Source; settings: Board["settings"] }> {
  const target = await db.period.findUnique({
    where: { id: semesterId },
    include: { centralSettings: true },
  });
  if (!target || target.deletedAt) throw notFound("Semestre não encontrado.");
  const config = target.centralSettings?.deletedAt === null ? target.centralSettings : null;
  const settings = {
    version: config?.version ?? 0,
    minimum: target.formationRiskLimit,
    criteria: config ? criteria.parse(config.criteria) : defaults,
  };
  return { target, settings };
}
/** Which kinds of academic record the school keeps in the app for its current students. */
function recordedKinds(
  rows: { studentId: string; sourceEnrollmentId: string | null; sourceProgressId: string | null }[],
  { members, academic }: { members: Set<string>; academic: Map<string, FormationAcademics> },
): Recorded {
  const records = rows.flatMap(({ studentId, sourceEnrollmentId, sourceProgressId }) => {
    const record = sourceProgressId ? academic.get(sourceProgressId) : undefined;
    // Same "studies today" as each proposal on the board.
    const current = !!sourceEnrollmentId || members.has(studentId);
    return current && record ? [record] : [];
  });
  return {
    grades: records.some((record) => record.gradeAverage !== null),
    attendance: records.some((record) => record.attendance !== null),
  };
}
/** Whoever left the semester frees the seat; the search offers them as a new entry. */
async function boardPlacements(
  ctx: Context,
  semesterId: string,
): Promise<{ rows: Row[]; prepared: Set<string> }> {
  const placements = await placementsFor(ctx, { semesterId });
  const ended = await endedPlacements(ctx, { semesterId });
  return {
    rows: placements.filter((row) => !ended.has(row.id)),
    prepared: new Set(placements.map((row) => row.studentId)),
  };
}
/** Who studies in the previous semester and has no proposal yet. */
function unpreparedOf(roster: Roster | null, prepared: Set<string>): Board["unprepared"] {
  return (
    roster?.current
      .filter((enrollment) => !prepared.has(enrollment.studentId))
      .map((enrollment) => ({
        studentId: enrollment.studentId,
        name: enrollment.student.fullName,
        classId: enrollment.classId,
        birthDate: enrollment.student.birthDate && dateOnly(enrollment.student.birthDate),
        preparable:
          enrollment.student.status === "ACTIVE" &&
          enrollment.class.status === "ACTIVE" &&
          enrollment.progressRecords.length > 0,
        reason: "Use Colocar alunos atuais para preparar as propostas.",
      })) ?? []
  );
}
export async function readCentral(ctx: Context, semesterId: string): Promise<Board> {
  const { database: db, staffUser, now } = ctx;
  const today = saoPauloDateOnly(now);
  const { target, settings } = await semesterSettings(ctx, semesterId);
  const rooms = await roomsFor(ctx, semesterId);
  const { rows, prepared } = await boardPlacements(ctx, semesterId);
  const roster = await population(ctx, { start: target.startDate, today: new Date(today) });
  const lastByStage = await lastStages(ctx, rows);
  const academic = await readFormationAcademics(db, {
    progressIds: rows.flatMap((row) => (row.sourceProgressId ? [row.sourceProgressId] : [])),
    now,
  });
  const studentIds = [...new Set(rows.map((row) => row.studentId))];
  const authorized = holdsCapability(staffUser, "contracts-receivables");
  const financial = authorized
    ? await renewalFinance(db, {
        ids: studentIds,
        today,
        start: target.startDate,
        end: target.endDate,
      })
    : null;

  const counts = await noteCounts(ctx, { rooms, studentIds });
  const members = new Set(roster?.current.map((enrollment) => enrollment.studentId));
  const recorded = recordedKinds(rows, { members, academic });
  const people = peopleFor(rows, {
    rooms,
    lastByStage,
    members,
    academic,
    recorded,
    financial,
    counts,
    today,
    start: dateOnly(target.startDate),
    limits: settings.criteria,
  });
  const physical = await physicalSeats(ctx, { rooms, start: target.startDate });
  const summary = summarizeRooms(rooms, { people, physical, minimum: settings.minimum, counts });
  const unprepared = unpreparedOf(roster, prepared);
  return {
    semester: {
      id: semesterId,
      name: target.name,
      start: dateOnly(target.startDate),
      end: dateOnly(target.endDate),
    },
    today,
    source: roster?.source ?? null,
    settings,
    rooms: summary,
    people,
    unprepared,
    roster,
    missing: new Set([
      ...people.filter((person) => person.gaps.length).map((person) => person.studentId),
      ...unprepared.map((person) => person.studentId),
    ]).size,
    hasAcademicData: recorded.grades || recorded.attendance,
    evaluated: new Set(
      people
        .filter((person) => person.grade !== null && person.attendance !== null)
        .map((person) => person.studentId),
    ).size,
  };
}
