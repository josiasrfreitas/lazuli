import { academicDayPolicy } from "../calendar/academic-day.js";
import { requireCurrentEnrollment } from "../enrollment/require-current.js";
import type { Prisma } from "@lazuli/db";
import { intervalsOverlap, sessionEndInstant } from "@lazuli/domain";
import type { AppointmentScheduleInput } from "@lazuli/validators";
import {
  dateOnly,
  recordSessionInclude,
  responsibleTeacher,
  timeOnly,
  type RecordSession,
} from "../class-records/data.js";
import { timeStringToDate } from "../classes/time.js";
import { assertNoTeacherConflict, assertTeacherEligible } from "../teachers/availability.js";
import { enrolledAtMeeting } from "./availability.js";
import { meetingsBetween, type TeacherMeeting } from "../teachers/schedule.js";
import { badRequest, notFound } from "../trpc/errors.js";
import type { AppointmentContext } from "./data.js";

type MeetingValues = {
  teacherId: string | null;
  date: Date;
  startTime: Date;
  endTime: Date;
  format: "IN_PERSON" | "ONLINE";
  targetClassSessionId: string | null;
};
type ResolvedMeeting = Omit<MeetingValues, "teacherId"> & {
  teacherId: string;
  student: Prisma.StudentGetPayload<true>;
};
type MeetingCandidate = { date: string; startTime: string; endTime: string };

export async function resolveAppointmentMeeting(
  context: AppointmentContext,
  input: AppointmentScheduleInput,
): Promise<ResolvedMeeting> {
  const { database, now } = context;
  const student = await database.student.findFirst({
    where: { id: input.studentId, deletedAt: null },
  });
  if (!student) throw notFound("Aluno não encontrado.");
  await requireCurrentEnrollment(context, input.studentId);
  const session = await destinationSession(context, input.meeting);
  if (input.meeting.kind === "CLASS" && (!session || session.status === "CANCELLED"))
    throw badRequest("A aula de destino não está disponível.");
  const values = appointmentValues(session, input.meeting);
  if (!values?.teacherId) throw badRequest("Defina um docente responsável pelo atendimento.");
  if (sessionEndInstant({ date: values.date, endTime: values.startTime }) <= now)
    throw badRequest("Escolha um horário que ainda não começou.");
  const date = dateOnly(values.date);
  const candidate: MeetingCandidate = {
    date,
    startTime: timeOnly(values.startTime),
    endTime: timeOnly(values.endTime),
  };
  await assertAcademicMeeting(context, { meeting: input.meeting, session, date });
  await assertAppointmentSlot(context, {
    values: { ...values, teacherId: values.teacherId },
    session,
    date,
    candidate,
  });
  await assertEnrollmentForAppointment(context, { input, date: values.date });
  await assertStudentAvailable(context, { studentId: input.studentId, candidate });
  return { ...values, teacherId: values.teacherId, student };
}

async function destinationSession(
  context: AppointmentContext,
  meeting: AppointmentScheduleInput["meeting"],
): Promise<RecordSession | null> {
  if (meeting.kind !== "CLASS") return null;
  return context.database.classSession.findFirst({
    where: {
      id: meeting.sessionId,
      deletedAt: null,
      class: { deletedAt: null, status: "ACTIVE" },
    },
    include: recordSessionInclude,
  });
}

function appointmentValues(
  session: RecordSession | null,
  meeting: AppointmentScheduleInput["meeting"],
): MeetingValues | null {
  if (session)
    return {
      teacherId: responsibleTeacher(session)?.id ?? null,
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      format: session.class.format,
      targetClassSessionId: session.id,
    };
  if (meeting.kind !== "INDEPENDENT") return null;
  return {
    teacherId: meeting.teacherId,
    date: new Date(meeting.date),
    startTime: timeStringToDate(meeting.startTime),
    endTime: timeStringToDate(meeting.endTime),
    format: meeting.format,
    targetClassSessionId: null,
  };
}

async function assertAppointmentSlot(
  context: AppointmentContext,
  {
    values,
    session,
    date,
    candidate,
  }: {
    values: MeetingValues & { teacherId: string };
    session: RecordSession | null;
    date: string;
    candidate: MeetingCandidate;
  },
): Promise<void> {
  const { database } = context;
  const closed = await database.schoolClosedDay.findFirst({
    where: { date: values.date, deletedAt: null },
  });
  if (closed) throw badRequest(`Sem atividades acadêmicas nesta data: ${closed.reason}.`);
  await assertTeacherEligible({ database, teacherId: values.teacherId, date });
  await assertNoTeacherConflict({
    database,
    teacherId: values.teacherId,
    from: date,
    through: date,
    slots: [],
    candidateMeetings: [candidate],
    ...(session
      ? {
          excludeMeeting: {
            classId: session.classId,
            slotId: session.scheduleSlotId,
            sessionId: session.id,
            date,
          },
        }
      : {}),
  });
}

async function assertEnrollmentForAppointment(
  context: AppointmentContext,
  { input, date }: { input: AppointmentScheduleInput; date: Date },
): Promise<void> {
  if (!input.enrollmentId) return;
  const enrollment = await context.database.enrollment.findFirst({
    where: { id: input.enrollmentId, studentId: input.studentId, deletedAt: null },
    include: { class: true },
  });
  if (!enrollment) throw badRequest("A matrícula não pertence ao aluno.");
  if (
    input.purpose === "PPT_COMPLEMENT" &&
    (enrollment.class.scheduleType !== "PERSONALIZED" ||
      enrollment.entryDate > date ||
      (enrollment.exitDate && enrollment.exitDate <= date))
  )
    throw badRequest("Complemento PPT exige uma matrícula PPT vigente na data.");
}

type Conflict = {
  classes: Set<string>;
  lesson: TeacherMeeting | undefined;
  booked: boolean;
};
type Lookup = (candidate: MeetingCandidate) => Conflict;

export async function studentConflicts(
  { database, now }: Pick<AppointmentContext, "database" | "now">,
  { studentId, from, through }: { studentId: string | undefined; from: string; through: string },
): Promise<Lookup> {
  const date = { gte: new Date(from), lte: new Date(through) };
  const select = { date: true, startTime: true, endTime: true };
  const [meetings, enrollments, appointments, visits] = await Promise.all([
    meetingsBetween({ database, from, through, now }),
    studentId
      ? database.enrollment.findMany({
          where: {
            studentId,
            deletedAt: null,
            entryDate: { lte: date.lte },
            OR: [{ exitDate: null }, { exitDate: { gt: date.gte } }],
          },
          select: { classId: true, entryDate: true, exitDate: true },
        })
      : [],
    studentId
      ? database.pedagogicalAppointment.findMany({
          where: { studentId, date, deletedAt: null, status: { not: "CANCELLED" } },
          select,
        })
      : [],
    studentId
      ? database.entryVisit.findMany({
          where: { candidate: { studentId }, date, deletedAt: null, status: { not: "CANCELLED" } },
          select,
        })
      : [],
  ]);
  const days = new Map<string, TeacherMeeting[]>();
  for (const meeting of meetings) {
    if (meeting.cancelled) continue;
    const group = days.get(meeting.date) ?? [];
    group.push(meeting);
    days.set(meeting.date, group);
  }
  const intervals = [...appointments, ...visits].map((row) => ({
    date: dateOnly(row.date),
    startTime: timeOnly(row.startTime),
    endTime: timeOnly(row.endTime),
  }));
  return (candidate) => {
    const overlaps = (days.get(candidate.date) ?? []).filter((row) =>
      intervalsOverlap(candidate, row),
    );
    return {
      classes: new Set(overlaps.map((row) => row.classId)),
      lesson: overlaps.find((row) => enrolledAtMeeting(enrollments, row)),
      booked: intervals.some(
        (row) => row.date === candidate.date && intervalsOverlap(candidate, row),
      ),
    };
  };
}

async function assertStudentAvailable(
  context: AppointmentContext,
  { studentId, candidate }: { studentId: string; candidate: MeetingCandidate },
): Promise<void> {
  const conflicts = await studentConflicts(context, {
    studentId,
    from: candidate.date,
    through: candidate.date,
  });
  const { lesson: scheduledClass, booked } = conflicts(candidate);
  if (scheduledClass)
    throw badRequest(
      `O aluno já tem aula em ${scheduledClass.classCode}, ${scheduledClass.startTime}–${scheduledClass.endTime}.`,
    );
  if (booked)
    throw badRequest("O aluno já tem outro atendimento ou aula experimental neste horário.");
}

async function assertAcademicMeeting(
  { database }: AppointmentContext,
  {
    meeting,
    session,
    date,
  }: { meeting: AppointmentScheduleInput["meeting"]; session: RecordSession | null; date: string },
): Promise<void> {
  if (meeting.kind === "INDEPENDENT") {
    const policy = await academicDayPolicy(database, date);
    if (policy.suspension)
      throw badRequest(`Sem atividades acadêmicas nesta data: ${policy.suspension}.`);
    if (policy.outsidePeriod && meeting.academicExceptionDate !== date)
      throw badRequest(
        "Atendimento fora do período acadêmico. Confirme o atendimento extra para esta data.",
      );
  } else if (session) {
    const period = await database.period.findFirst({
      where: {
        deletedAt: null,
        classes: { some: { id: session.classId } },
        startDate: { lte: session.date },
        endDate: { gte: session.date },
      },
      select: { id: true },
    });
    if (!period) throw badRequest("A aula de destino está fora do semestre da turma.");
  }
}
