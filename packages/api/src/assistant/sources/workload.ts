import { isUnfinishedLesson } from "../../teachers/lesson-time.js";
import { responsibleTeacherId, teachingMinutes } from "@lazuli/domain";
import { meetingsBetween } from "../../teachers/schedule.js";
import { completedLessonTeacher } from "../../teachers/monthly-hours.js";
import {
  completedAppointmentMinutes,
  independentTeachingTime,
} from "../../teachers/appointment-hours.js";
import { appointments } from "./appointments.js";
import { dateRange } from "./grades.js";
import { catalogLabels } from "./labels.js";
import { checkSize, clock, eventColumns, eventDate, timeColumns } from "./makeups.js";
import {
  field,
  flag,
  label,
  limit,
  quantity,
  classReference,
  stage,
  teacher,
  type ReadContext,
  type Source,
} from "./contract.js";
import type { Row } from "../result.js";

const minutesPerHour = 60;
async function workloadClasses(context: ReadContext, ids: readonly string[]): Promise<string[]> {
  const filter = { in: [...ids] };
  const dates = dateRange(context);
  const rows = await context.tx.class.findMany({
    where: {
      deletedAt: null,
      OR: [
        { teacherId: filter },
        { teacherAssignments: { some: { teacherId: filter } } },
        { substitutions: { some: { teacherId: filter, date: dates } } },
        {
          sessions: {
            some: {
              date: dates,
              OR: [{ usualTeacherId: filter }, { classRecord: { teachingTeacherId: filter } }],
            },
          },
        },
      ],
    },
    take: limit + 1,
    select: { id: true },
  });
  checkSize(rows.length);
  return rows.map((row) => row.id);
}
async function lessonTimes(context: ReadContext): Promise<Row[]> {
  const { tx, references, personIds, now } = context;
  const ids = personIds?.get("professor");
  const meetings = await meetingsBetween({
    database: tx,
    from: context.from ?? "0001-01-01",
    through: context.to ?? "9999-12-31",
    now,
    ...(ids ? { classIds: await workloadClasses(context, ids) } : {}),
    budget: { take: limit + 1, check: checkSize },
  });
  const sessionIds = meetings.flatMap((row) => (row.sessionId ? [row.sessionId] : []));
  const sessions = await tx.classSession.findMany({
    where: { id: { in: sessionIds }, deletedAt: null, status: "SCHEDULED" },
    select: {
      id: true,
      attendanceConfirmedAt: true,
      classRecord: { select: { deletedAt: true, teachingTeacherId: true } },
    },
  });
  const actual = new Map(
    sessions.map(({ id, classRecord, attendanceConfirmedAt }) => {
      const recorded = classRecord && !classRecord.deletedAt ? classRecord.teachingTeacherId : null;
      return [
        id,
        {
          recorded,
          confirmed: Boolean(attendanceConfirmedAt),
          completed: Boolean(completedLessonTeacher(recorded, attendanceConfirmedAt)),
        },
      ] as const;
    }),
  );
  const classes = await tx.class.findMany({
    where: { id: { in: [...new Set(meetings.map((row) => row.classId))] } },
    select: { id: true, sharedStageId: true },
  });
  const stages = new Map(classes.map((row) => [row.id, row.sharedStageId]));
  const labels = await catalogLabels(context);
  return meetings.flatMap((row) => {
    const session = row.sessionId ? actual.get(row.sessionId) : undefined;
    const teacherId = session?.recorded ?? responsibleTeacherId(row);
    if (!teacherId || (ids && !ids.includes(teacherId))) return [];
    return [
      {
        ...eventDate(row.date),
        ...clock(row.startTime),
        fim: row.endTime,
        confirmed: Boolean(session?.confirmed),
        completed: Boolean(session?.completed),
        professor: references.token(teacherId),
        turma: references.token(row.classId),
        estagio: labels.stage(stages.get(row.classId)),
        aula: row.sessionId ? references.token(row.sessionId) : null,
      },
    ];
  });
}
function workloadVisits(lessons: Row[], visits: Row[]): Row[] {
  const bySession = new Map(lessons.filter((row) => row.aula).map((row) => [row.aula, row]));
  return visits.flatMap((visit) => {
    const target = typeof visit.aula === "string" ? visit.aula : null;
    if (independentTeachingTime(target)) return [visit];
    const lesson = bySession.get(target);
    if (!lesson || visit.destino_cancelado) return [];
    return [
      {
        ...visit,
        professor: lesson.professor ?? null,
        hora: lesson.hora ?? null,
        fim: lesson.fim ?? null,
        data: lesson.data ?? null,
      },
    ];
  });
}
function durationFields(
  hours: number,
  { types, lesson, during }: { types: Set<string>; lesson: boolean; during: number },
): Row {
  const makeup = !lesson && types.has("MAKEUP");
  const test = !lesson && !makeup && types.has("ASSESSMENT");
  return {
    horas_turma: lesson ? hours : 0,
    horas_reposicao_fora_da_aula: makeup ? hours : 0,
    atendimentos_durante_a_aula: lesson ? during : 0,
    horas_teste: test ? hours : 0,
    horas_outros: [lesson, makeup, test].some(Boolean) ? 0 : hours,
  };
}
// Distribute independent appointments across overlapping intervals without repeating their minutes.
function completedShare(row: Row): number {
  if (!row.agendamento) return row.completed ? 1 : 0;
  if (row.aula) return 0;
  const planned = Number(row.previstos_min);
  return planned > 0
    ? completedAppointmentMinutes(
        {
          status: String(row.situacao),
          performedMinutes: typeof row.realizados_min === "number" ? row.realizados_min : null,
        },
        planned,
      ) / planned
    : 0;
}
function interval(
  active: Row[],
  { start, end, now }: { start: string; end: string; now: Date },
): Row {
  const lesson = active.find((row) => !row.agendamento);
  const base = lesson ?? active[0]!;
  const hours = teachingMinutes({ startTime: start, endTime: end }) / minutesPerHour;
  const ended = !isUnfinishedLesson({ date: String(base.data), endTime: end }, now);
  const types = new Set(active.map((row) => String(row.tipo ?? "turma")));
  return {
    ...eventDate(String(base.data)),
    professor: String(base.professor),
    turno: String(base.turno),
    hora: start,
    fim: end,
    horas: hours,
    encerrado: ended,
    horas_realizadas: hours * active.reduce((total, row) => total + completedShare(row), 0),
    horas_sem_chamada_confirmada: ended && lesson && !lesson.confirmed ? hours : 0,
    turma: lesson?.turma ?? null,
    estagio: lesson?.estagio ?? null,
    ...durationFields(hours, {
      types,
      lesson: Boolean(lesson),
      during: active.filter((row) => row.agendamento && row.hora === start).length,
    }),

    atividades: active.length,
    tipos: [...types].toSorted().join("+"),
  };
}
function segments(rows: Row[], now: Date): Row[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (!row.professor || row.situacao === "CANCELLED") continue;
    const key = String(row.professor) + "/" + String(row.data);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const output: Row[] = [];
  for (const group of groups.values()) {
    const times = [
      ...new Set(group.flatMap((row) => [String(row.hora), String(row.fim)])),
    ].toSorted();
    for (const [index, start] of times.entries()) {
      const end = times[index + 1];
      if (!end) break;
      const active = group.filter((row) => String(row.hora) <= start && String(row.fim) >= end);
      if (active.length > 0) output.push(interval(active, { start, end, now }));
      checkSize(output.length);
    }
  }
  return output.toSorted(
    (left, right) =>
      String(left.data).localeCompare(String(right.data)) ||
      String(left.hora).localeCompare(String(right.hora)),
  );
}
const hours = quantity("hours");
export const workload: Source = {
  key: "lista_carga",
  subject: "carga docente",
  example: "encerrado=false",
  meaning:
    "Horas dadas = soma de horas_realizadas (aulas e atendimentos independentes). horas_sem_chamada_confirmada ficam fora desse total. Previstas = soma de horas com encerrado=false. Para o restante do mês inclua hoje e refaça a consulta se a lista terminar antes do último dia. Intervalos por professor sem duplicar horários.",
  date: { column: "data", basis: "event", meaning: "Data da aula ou do atendimento." },
  paths: ["classes.sessions", "classRecords.list", "appointments.list"],
  capabilities: ["teacher-performance"],
  columns: {
    ...eventColumns,
    professor: field("Professor", teacher),
    turno: timeColumns.turno,
    hora: timeColumns.hora,
    fim: field("Fim", label),
    encerrado: field("Intervalo encerrado", flag),
    horas: field("Horas", hours),
    horas_realizadas: field("Horas realizadas", hours),
    horas_sem_chamada_confirmada: field("Horas sem chamada confirmada", hours),
    turma: field("Turma", classReference),
    estagio: field("Estágio", stage),
    horas_turma: field("Horas de turma", hours),
    horas_reposicao_fora_da_aula: field("Horas de reposição fora da aula", hours),
    atendimentos_durante_a_aula: field("Atendimentos iniciados durante a aula", quantity("count")),
    horas_teste: field("Horas de avaliação", hours),
    horas_outros: field("Outras horas", hours),
    atividades: field("Atividades simultâneas", quantity("count")),
    tipos: field("Tipos", label),
  },
  async query(context) {
    const lessons = await lessonTimes(context);
    const visits = await appointments.query(context);
    return segments([...lessons, ...workloadVisits(lessons, visits)], context.now);
  },
};
