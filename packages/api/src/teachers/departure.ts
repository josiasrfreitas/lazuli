import { isFutureLesson } from "./lesson-time.js";
import { createHash } from "node:crypto";
import { hasTeacherIdentity } from "./identity.js";
import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { badRequest, notFound } from "../trpc/errors.js";
import { freezeStartedMeetings } from "./freeze-today.js";
import { lockTeacher } from "./availability.js";
import { meetingsBetween, type TeacherMeeting } from "./schedule.js";
import { responsibilitySelect, usualTeacherOn } from "./responsibility.js";
import {
  independentAppointments,
  type IndependentAppointment,
} from "./independent-appointments.js";
const ISO_DATE_LENGTH = 10;
type DepartureCommitment = Pick<
  TeacherMeeting,
  "classId" | "slotId" | "sessionId" | "classCode" | "date" | "startTime" | "endTime"
>;
type DepartureImpactResult = {
  appointments: IndependentAppointment[];
  token: string;
  commitments: DepartureCommitment[];
  revocations: { id: string; recordedAt: Date }[];
};
type DeparturePreviewResult = {
  appointments: IndependentAppointment[];
  token: string;
  commitments: DepartureCommitment[];
  revokedSubstitutions: number;
};

type Departure = {
  database: Prisma.TransactionClient;
  teacherId: string;
  effectiveDate: string;
  now: Date;
};
async function departureImpact(input: Departure): Promise<DepartureImpactResult> {
  if (input.effectiveDate < saoPauloDateOnly(input.now))
    throw badRequest("A saída não pode ser retroativa.");
  const teacher = await input.database.user.findUnique({
    where: { id: input.teacherId },
    select: {
      employeeProfile: { select: { userId: true } },
      role: true,
      deletedAt: true,
      teacherProfile: { select: { departureDate: true, deletedAt: true } },
    },
  });
  if (!teacher || !hasTeacherIdentity(teacher) || teacher.deletedAt)
    throw notFound("Docente não encontrado.");
  if (teacher.teacherProfile?.departureDate)
    throw badRequest("Saída já programada para este docente.");
  await assertNoPendingIntroduction(input);
  const semester = await input.database.period.findFirst({
    where: { deletedAt: null, endDate: { gte: new Date(input.effectiveDate) } },
    orderBy: { endDate: "desc" },
    select: { endDate: true },
  });
  const meetings = await meetingsBetween({
    database: input.database,
    from: input.effectiveDate,
    through: semester?.endDate.toISOString().slice(0, ISO_DATE_LENGTH) ?? input.effectiveDate,
    now: input.now,
  });
  const commitments = departureCommitments(meetings, input.teacherId);
  const appointments = await independentAppointments(input.database, {
    from: input.effectiveDate,
    teacherId: input.teacherId,
  });
  const revocations = await departureRevocations(input);
  const token = createHash("sha256")
    .update(
      JSON.stringify({
        appointments,
        commitments,
        revocations: revocations.map((row) => [row.id, row.recordedAt]),
        effectiveDate: input.effectiveDate,
      }),
    )
    .digest("hex");
  return { token, commitments, appointments, revocations };
}
async function assertNoPendingIntroduction(input: Departure): Promise<void> {
  const introduction = await input.database.entryVisit.findFirst({
    where: {
      teacherId: input.teacherId,
      kind: "INTRODUCTION",
      status: "SCHEDULED",
      date: { gte: new Date(input.effectiveDate) },
      deletedAt: null,
    },
  });
  if (introduction)
    throw badRequest(
      "Remarque ou cancele as aulas experimentais individuais pendentes a partir da saída antes de encerrar a atuação.",
    );
}
export async function departurePreview(input: Departure): Promise<DeparturePreviewResult> {
  const impact = await departureImpact(input);
  return {
    token: impact.token,
    commitments: impact.commitments,
    appointments: impact.appointments,
    revokedSubstitutions: impact.revocations.length,
  };
}
export async function scheduleDeparture(
  input: Departure & { token: string; recordedById: string },
): Promise<void> {
  await lockTeacher(input.database, input.teacherId);
  const existing = await input.database.teacherProfile.findUnique({
    where: { userId: input.teacherId },
    select: { departureDate: true, departureRecordedById: true },
  });
  if (
    existing?.departureDate?.toISOString().slice(0, ISO_DATE_LENGTH) === input.effectiveDate &&
    existing.departureRecordedById === input.recordedById
  )
    return;
  const impact = await departureImpact(input);
  if (impact.token !== input.token)
    throw badRequest("A prévia mudou. Revise os compromissos antes de confirmar.");
  await freezeStartedMeetings({
    database: input.database,
    teacherId: input.teacherId,
    effectiveDate: input.effectiveDate,
    now: input.now,
  });
  await input.database.classSubstitution.updateMany({
    where: { id: { in: impact.revocations.map((row) => row.id) }, revokedAt: null },
    data: { revokedAt: input.now, revokedById: input.recordedById },
  });
  const values = {
    departureDate: new Date(input.effectiveDate),
    departureRecordedAt: input.now,
    departureRecordedById: input.recordedById,
  };
  await input.database.teacherProfile.upsert({
    where: { userId: input.teacherId },
    create: { userId: input.teacherId, ...values },
    update: values,
  });
}

function departureCommitments(
  meetings: TeacherMeeting[],
  teacherId: string,
): DepartureCommitment[] {
  const commitments = meetings
    .filter(
      (row) =>
        row.editable && (row.usualTeacherId === teacherId || row.substituteTeacherId === teacherId),
    )
    .map((row) => ({
      classId: row.classId,
      slotId: row.slotId,
      sessionId: row.sessionId,
      classCode: row.classCode,
      date: row.date,
      startTime: row.startTime,
      endTime: row.endTime,
    }));
  return commitments;
}

async function departureRevocations(
  input: Departure,
): Promise<DepartureImpactResult["revocations"]> {
  const substitutions = await input.database.classSubstitution.findMany({
    where: { revokedAt: null, date: { gte: new Date(input.effectiveDate) } },
    select: {
      id: true,
      teacherId: true,
      date: true,
      recordedAt: true,
      scheduleSlot: { select: { startTime: true } },
      classSession: { select: { startTime: true } },
      class: { select: responsibilitySelect },
    },
    orderBy: { id: "asc" },
  });
  const revocations = substitutions.filter((row) => {
    const start = row.classSession?.startTime ?? row.scheduleSlot?.startTime;
    return (
      start &&
      isFutureLesson({ date: row.date, startTime: start }, input.now) &&
      (row.teacherId === input.teacherId ||
        usualTeacherOn(row.class, row.date)?.id === input.teacherId)
    );
  });
  return revocations;
}
