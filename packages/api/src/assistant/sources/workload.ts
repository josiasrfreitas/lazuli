import { isUnfinishedLesson } from "../../teachers/lesson-time.js";
import { responsibleTeacherId, teachingMinutes } from "@lazuli/domain";
import { meetingsBetween } from "../../teachers/schedule.js";
import { independentTeachingTime } from "../../teachers/appointment-hours.js";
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
  const records = await tx.classSessionRecord.findMany({
    where: { deletedAt: null, classSessionId: { in: sessionIds } },
    select: { classSessionId: true, teachingTeacherId: true },
  });
  const actual = new Map(records.map((row) => [row.classSessionId, row.teachingTeacherId]));
  const classes = await tx.class.findMany({
    where: { id: { in: [...new Set(meetings.map((row) => row.classId))] } },
    select: { id: true, sharedStageId: true },
  });
  const stages = new Map(classes.map((row) => [row.id, row.sharedStageId]));
  const labels = await catalogLabels(context);
  return meetings.flatMap((row) => {
    const teacherId =
      (row.sessionId ? actual.get(row.sessionId) : null) ?? responsibleTeacherId(row);
    if (!teacherId || (ids && !ids.includes(teacherId))) return [];
    return [
      {
        ...eventDate(row.date),
        ...clock(row.startTime),
        fim: row.endTime,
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
function interval(active: Row[], { start, end }: { start: string; end: string }): Row {
  const lesson = active.find((row) => !row.agendamento);
  const base = lesson ?? active[0]!;
  const hours = teachingMinutes({ startTime: start, endTime: end }) / minutesPerHour;
  const types = new Set(active.map((row) => String(row.tipo ?? "turma")));
  return {
    ...eventDate(String(base.data)),
    professor: String(base.professor),
    turno: String(base.turno),
    hora: start,
    fim: end,
    horas: hours,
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
function segments(rows: Row[]): Row[] {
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
      if (active.length > 0) output.push(interval(active, { start, end }));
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
  example: "encerrado=true",
  meaning:
    "Carga docente datada. Intervalos por professor sem duplicar simultâneos. Horas de relógio em parcelas exclusivas. Atendimento dentro da aula não aumenta a carga. Inclui aulas e atendimentos, não visitas. Sem teto contratual. Para horas dadas use encerrado=true (intervalo já terminou), para previstas use encerrado=false. O fim do intervalo não comprova realização. Professor registrado prevalece sobre o previsto. Uma atividade pode aparecer em vários intervalos.",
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
    return segments([...lessons, ...workloadVisits(lessons, visits)]).map((row) => ({
      ...row,
      encerrado: !isUnfinishedLesson(
        { date: String(row.data), endTime: String(row.fim) },
        context.now,
      ),
    }));
  },
};
