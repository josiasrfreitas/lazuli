import { CLASS_REFERENCE_CAPACITY, saoPauloDateOnly } from "@lazuli/domain";
import { readFormationAcademics, readNextActiveStageIds } from "@lazuli/db/formation";
import { enrolledOn } from "@lazuli/db/enrollment-on";
import { renewalFinance } from "../../finance/index.js";
import { visibleNotes } from "../../notes/scope.js";
import { holdsCapability } from "../../trpc/rbac.js";
import { notFound } from "../../trpc/errors.js";
import { dateOnly, readSlots, type OrganizationContext } from "../data.js";
import { criteria, defaults } from "./contracts.js";

type Context = OrganizationContext;
const stageSelect = {
  id: true,
  name: true,
  internalCode: true,
  trackId: true,
  sequence: true,
  status: true,
  deletedAt: true,
  track: { select: { name: true, status: true, deletedAt: true } },
} as const;
export async function roomsFor({ database }: Context, semesterId: string) {
  const plans = await database.semesterClassPlan.findMany({
    where: { semesterId, closedAt: null, deletedAt: null },
    select: {
      id: true,
      name: true,
      version: true,
      classId: true,
      sourceClassId: true,
      sharedStageId: true,
      scheduleType: true,
      format: true,
      slots: true,
      startsOn: true,
      teacher: { select: { name: true, deletedAt: true } },
      class: { select: { capacity: true, deletedAt: true, status: true } },
      sharedStage: { select: stageSelect },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return plans
    .filter((p) => !p.classId || (p.class?.deletedAt === null && p.class.status === "ACTIVE"))
    .map((p) => ({
      id: p.id,
      version: p.version,
      name: p.name,
      classId: p.classId,
      sourceClassId: p.sourceClassId,
      stageId: p.sharedStageId,
      stage: p.sharedStage?.name ?? null,
      format: p.format,
      scheduleType: p.scheduleType,
      teacher: p.teacher?.deletedAt === null ? p.teacher.name : null,
      slots: readSlots(p.slots),
      startsOn: p.startsOn ? dateOnly(p.startsOn) : null,
      capacity: p.scheduleType === "VIP" ? 1 : (p.class?.capacity ?? CLASS_REFERENCE_CAPACITY),
    }));
}
export async function physicalSeats(
  ctx: Context,
  rooms: Awaited<ReturnType<typeof roomsFor>>,
  start: Date,
) {
  const plans = new Map(rooms.flatMap((r) => (r.classId ? [[r.classId, r.id] as const] : [])));
  const result = new Map<string, Set<string>>();
  if (!plans.size) return result;
  const links = await ctx.database.enrollment.findMany({
    where: {
      ...enrolledOn(start),
      classId: { in: [...plans.keys()] },
      student: { deletedAt: null },
    },
    select: { classId: true, studentId: true },
  });
  for (const link of links) {
    const id = plans.get(link.classId)!;
    const members = result.get(id) ?? new Set<string>();
    members.add(link.studentId);
    result.set(id, members);
  }
  return result;
}
export async function placementsFor({ database }: Context, semesterId: string, ids?: string[]) {
  return database.semesterPlacement.findMany({
    where: {
      semesterId,
      deletedAt: null,
      student: { deletedAt: null },
      ...(ids ? { id: { in: ids } } : {}),
    },
    include: {
      student: { select: { fullName: true } },
      confirmedBy: { select: { name: true } },
      stage: { select: stageSelect },
      sourceEnrollment: { select: { classId: true, deletedAt: true } },
      sourceProgress: { select: { deletedAt: true, stage: { select: stageSelect } } },
      caseEvents: {
        where: { kind: "RISK" },
        select: { riskReason: true, narrative: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
      },
    },
    orderBy: [{ student: { fullName: "asc" } }, { id: "asc" }],
  });
}
export type Row = Awaited<ReturnType<typeof placementsFor>>[number];
export async function lastStages({ database }: Context, rows: Row[]) {
  const sources = rows.flatMap((r) => {
    const stage = r.sourceProgress?.stage;
    return stage &&
      !r.sourceProgress?.deletedAt &&
      !stage.deletedAt &&
      !stage.track.deletedAt &&
      stage.status === "ACTIVE" &&
      stage.track.status === "ACTIVE"
      ? [stage.id]
      : [];
  });
  const successors = await readNextActiveStageIds(database, [...new Set(sources)]);
  const legacy = rows.flatMap(({ sourceProgress }) => {
    const stage = sourceProgress?.stage;
    return stage?.status === "LEGACY" &&
      !sourceProgress?.deletedAt &&
      !stage.deletedAt &&
      !stage.track.deletedAt
      ? [stage]
      : [];
  });
  if (legacy.length) {
    // For retired stages even a retired successor rules out the end of the track.
    const ends = await database.stage.groupBy({
      by: ["trackId"],
      where: { trackId: { in: [...new Set(legacy.map((s) => s.trackId))] }, deletedAt: null },
      _max: { sequence: true },
    });
    const last = new Map(ends.map((e) => [e.trackId, e._max.sequence]));
    for (const stage of legacy)
      if (last.get(stage.trackId) === stage.sequence) successors.set(stage.id, null);
  }
  return successors;
}
export function isLast(row: Row, successors: Map<string, string | null>) {
  const stage = row.sourceProgress?.stage;
  return stage && successors.has(stage.id) ? successors.get(stage.id) === null : null;
}

async function population(ctx: Context, start: Date, today: Date) {
  const source = await ctx.database.period.findFirst({
    where: { startDate: { lt: start }, deletedAt: null },
    orderBy: { startDate: "desc" },
    select: { id: true, name: true, startDate: true, endDate: true },
  });
  if (!source || source.startDate > today) return null;
  const where = { class: { semesterId: source.id, deletedAt: null }, student: { deletedAt: null } };
  const at = async (day: Date) =>
    ctx.database.enrollment.findMany({
      where: {
        ...enrolledOn(day),
        class: where.class,
        student: where.student,
        AND: [{ OR: [{ exitReason: null }, { exitReason: { not: "CORRECTION" } }] }],
      },
      select: { studentId: true, classId: true, student: { select: { fullName: true } } },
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

export function entryState(items: readonly (string | undefined)[]) {
  if (items.includes("overdue")) return "overdue";
  if (items.some((item) => !item || item === "unknown")) return "unknown";
  if (items.every((item) => item === "paid" || item === "signed")) return "ready";
  if (items.every((item) => item === "paid" || item === "signed" || item === "dated"))
    return "dated";
  return "pending";
}

export async function readCentral(ctx: Context, semesterId: string) {
  const { database: db, staffUser, now } = ctx;
  const today = saoPauloDateOnly(now);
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
  const rooms = await roomsFor(ctx, semesterId);
  const rows = await placementsFor(ctx, semesterId);
  const roster = await population(ctx, target.startDate, new Date(today));
  const successors = await lastStages(ctx, rows);
  const academic = await readFormationAcademics(db, {
    progressIds: rows.flatMap((r) => (r.sourceProgressId ? [r.sourceProgressId] : [])),
    now,
  });
  const studentIds = [...new Set(rows.map((r) => r.studentId))];
  const authorized = holdsCapability(staffUser, "contracts-receivables");
  const financial = authorized
    ? await renewalFinance(db, studentIds, today, target.startDate)
    : null;
  const notes = await db.note.groupBy({
    by: ["studentId", "planId", "classId"],
    where: {
      AND: [
        visibleNotes(staffUser),
        {
          OR: [
            { studentId: { in: studentIds } },
            { planId: { in: rooms.map((r) => r.id) } },
            { classId: { in: rooms.flatMap((r) => (r.classId ? [r.classId] : [])) } },
          ],
        },
      ],
    },
    _count: true,
  });
  const counts = new Map(notes.map((n) => [n.studentId ?? n.planId ?? n.classId, n._count]));
  const origins = new Map(rooms.map((r) => [r.sourceClassId, r.id]));
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const members = new Set(roster?.current.map((e) => e.studentId));
  const people = rows.map((r) => {
    const last = isLast(r, successors);
    const current = !!r.sourceEnrollmentId || members.has(r.studentId);
    const room = r.planId ? byId.get(r.planId) : null;
    const origin = r.sourceEnrollment?.classId
      ? (origins.get(r.sourceEnrollment.classId) ?? null)
      : null;
    const record = academic.get(r.sourceProgressId ?? "");
    const grade = record?.gradeAverage ?? null;
    const attendance = record?.attendance ?? null;
    const finance = financial?.get(r.studentId) ?? null;
    const finished = r.finishingDecision === "DONE" && !!r.declinedAt;
    const finishing = finished
      ? "done"
      : last && r.finishingDecision !== "CHANGE_TRACK"
        ? "open"
        : null;
    const exit =
      r.declinedAt && !finished
        ? {
            reason: r.declinedReason,
            lastDay: r.exitLastDay ? dateOnly(r.exitLastDay) : null,
            informedBy: r.exitInformedBy,
            pending: r.exitPending,
            signed: r.exitSigned,
            at: r.declinedAt,
          }
        : null;
    const confirmation =
      !r.declinedAt && r.confirmedAt && r.confirmedBy
        ? { at: r.confirmedAt, by: r.confirmedBy.name, byId: r.confirmedById }
        : null;
    const financeGap = !authorized
      ? "Acesso financeiro restrito"
      : !finance
        ? "Contrato não registrado"
        : !finance.contractEnd
          ? "Fim do contrato não informado"
          : null;
    const renewal =
      !r.declinedAt &&
      !r.finishingDecision &&
      finance?.contractEnd &&
      finance.contractEnd < dateOnly(target.startDate)
        ? last
          ? "decision"
          : last === false && current && finance.durationMonths === 12
            ? "presumed"
            : "unrecorded"
        : null;
    const gaps: string[] = [];
    if (exit && (!exit.reason || !exit.lastDay || exit.pending === null || exit.signed === null))
      gaps.push("Registro de saída incompleto");
    if (!exit && !finished) {
      if (r.exitRiskActive && !r.caseEvents[0]?.riskReason && !r.caseEvents[0]?.narrative.trim())
        gaps.push("Motivo do risco não informado");
      if (!r.stageId) gaps.push("Estágio a definir");
      if (!room)
        gaps.push(
          !r.stageId
            ? "Defina o estágio antes da turma"
            : rooms.some((p) => p.stageId === r.stageId || p.scheduleType === "PERSONALIZED")
              ? "Sem turma"
              : "Falta criar a turma",
        );
      if (current && grade === null) gaps.push("Sem nota");
      if (current && attendance === null) gaps.push("Sem frequência");
      if (current && last === null) gaps.push("Percurso não informado");
      if (financeGap && authorized) gaps.push(financeGap);
      if (!current && authorized) {
        if (!finance || finance.enrollment.state === "unknown")
          gaps.push("Matrícula sem informação");
        if (!finance || finance.material.state === "unknown") gaps.push("Material sem informação");
        if (finance?.signature.state !== "signed") gaps.push("Assinatura sem informação");
      }
    }
    const hold: string[] = [],
      warn: string[] = [];
    const rule = (mode: string, label: string, hit: boolean) => {
      if (hit && mode !== "off") (mode === "hold" ? hold : warn).push(label);
    };
    const limits = settings.criteria;
    if (r.exitRiskActive || r.continuity === "LEAVING") hold.push("Risco informado pela equipe");
    if (current) {
      rule(limits.grade, "Nota", grade !== null && grade < limits.gradeFloor);
      rule(
        limits.attendance,
        "Frequência",
        attendance !== null && attendance < limits.attendanceFloor / 100,
      );
      rule(limits.installment, "Parcela atrasada", finance?.lateInstallment === true);
      rule(limits.material, "Material", finance?.material.state === "overdue");
    }
    return {
      id: r.id,
      version: r.version,
      studentId: r.studentId,
      name: r.student.fullName,
      stageId: r.stageId,
      stage: r.stage?.name ?? null,
      trackId: r.trackId,
      origin,
      roomId: room?.id ?? null,
      exitFlow:
        dateOnly(target.startDate) <= today
          ? ("enrollment" as const)
          : r.publishedAt
            ? ("formation" as const)
            : ("central" as const),
      sourceClassId: r.sourceEnrollment?.classId ?? null,
      publishedAt: r.publishedAt,
      confirmation,
      exit,
      finishing,
      lastStage: last,
      grade,
      attendance,
      gradesIncomplete: record?.gradesIncomplete ?? null,
      finance,
      financeGap,
      renewal,
      entry: current
        ? null
        : {
            state: entryState([
              finance?.enrollment.state,
              finance?.material.state,
              finance?.signature.state,
            ]),
            enrollment: finance?.enrollment ?? null,
            material: finance?.material ?? null,
            signature: finance?.signature ?? null,
          },
      gaps,
      hold,
      warn,
      riskActive: r.exitRiskActive,
      teamRisk: r.exitRiskActive ? (r.caseEvents[0]?.riskReason ?? null) : null,
      noteCount: counts.get(r.studentId) ?? 0,
    };
  });
  const grouped = new Map<string | null, typeof people>();
  for (const person of people) {
    const group = grouped.get(person.roomId) ?? [];
    group.push(person);
    grouped.set(person.roomId, group);
  }
  const physical = await physicalSeats(ctx, rooms, target.startDate);
  const summary = rooms.map((room) => {
    const seats = grouped.get(room.id) ?? [];
    const taken = new Set([
      ...(physical.get(room.id) ?? []),
      ...seats.filter((p) => !p.exit && p.finishing !== "done").map((p) => p.studentId),
    ]).size;
    const certain = seats.filter(
      (p) =>
        !p.exit &&
        !p.finishing &&
        (p.confirmation ||
          p.entry?.state === "ready" ||
          (!p.entry && !p.gaps.length && !p.hold.length)),
    ).length;
    return {
      ...room,
      gaps: [
        ...(!room.teacher ? ["Docente a definir"] : []),
        ...(!room.slots.length ? ["Horário a definir"] : []),
        ...(!room.startsOn ? ["Início a definir"] : []),
      ],
      taken,
      vacant: Math.max(0, room.capacity - taken),
      certain,
      belowMinimum: certain < settings.minimum,
      missing: new Set(seats.filter((p) => p.gaps.length).map((p) => p.studentId)).size,
      noteCount: (counts.get(room.id) ?? 0) + (room.classId ? (counts.get(room.classId) ?? 0) : 0),
    };
  });
  const prepared = new Set(studentIds);
  const unprepared =
    roster?.current
      .filter((e) => !prepared.has(e.studentId))
      .map((e) => ({
        studentId: e.studentId,
        name: e.student.fullName,
        classId: e.classId,
        reason: "Use Colocar alunos atuais para preparar as propostas.",
      })) ?? [];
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
      ...people.filter((p) => p.gaps.length).map((p) => p.studentId),
      ...unprepared.map((p) => p.studentId),
    ]).size,
    evaluated: new Set(
      people.filter((p) => p.grade !== null && p.attendance !== null).map((p) => p.studentId),
    ).size,
  };
}
export type Board = Awaited<ReturnType<typeof readCentral>>;
