import { teachingMinutes } from "@lazuli/domain";
import {
  recordSessionInclude,
  responsibleTeacher,
  dateOnly,
  timeOnly,
} from "../../class-records/data.js";
import { appointments } from "./appointments.js";
import { dateRange } from "./grades.js";
import { catalogLabels } from "./labels.js";
import { checkSize, clock, eventColumns, eventDate, timeColumns } from "./makeups.js";
import {
  field,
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
async function lessonTimes(context: ReadContext): Promise<Row[]> {
  const { tx, references, personIds } = context;
  const ids = personIds?.get("professor");
  const filter = { in: [...(ids ?? [])] };
  const sessions = await tx.classSession.findMany({
    where: {
      date: dateRange(context),
      deletedAt: null,
      status: "SCHEDULED",
      class: { deletedAt: null },
      ...(ids
        ? {
            OR: [
              { usualTeacherId: filter },
              { classRecord: { teachingTeacherId: filter } },
              { class: { teacherId: filter } },
              { class: { teacherAssignments: { some: { teacherId: filter } } } },
              { class: { substitutions: { some: { teacherId: filter } } } },
            ],
          }
        : {}),
    },
    take: limit + 1,
    select: {
      id: true,
      date: true,
      startTime: true,
      endTime: true,
      scheduleSlotId: true,
      responsibilityFrozenAt: true,
      usualTeacherId: true,
      classId: true,
      class: { select: { ...recordSessionInclude.class.select, sharedStageId: true } },
      classRecord: {
        select: {
          deletedAt: true,
          teachingTeacher: recordSessionInclude.classRecord.include.teachingTeacher,
        },
      },
    },
  });
  checkSize(sessions.length);
  const labels = await catalogLabels(context);
  return sessions.flatMap((row) => {
    const person = responsibleTeacher({
      ...row,
      classRecord: row.classRecord?.deletedAt ? null : row.classRecord,
    });
    if (!person || (ids && !ids.includes(person.id))) return [];
    return [
      {
        ...eventDate(dateOnly(row.date)),
        ...clock(timeOnly(row.startTime)),
        fim: timeOnly(row.endTime),
        professor: references.token(person.id),
        turma: references.token(row.classId),
        estagio: labels.stage(row.class.sharedStageId),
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
  example: "de=2026-01-01",
  meaning:
    "Carga docente datada. Intervalos por professor sem duplicar simultâneos. Horas de relógio em parcelas exclusivas. Atendimento dentro da aula não aumenta a carga. Inclui aulas e atendimentos, não visitas. Sem teto contratual. Inclui horários futuros. Uma atividade pode aparecer em vários intervalos.",
  date: { column: "data", basis: "event", meaning: "Data da aula ou do atendimento." },
  paths: ["classes.sessions", "classRecords.list", "appointments.list"],
  capabilities: ["teacher-performance"],
  columns: {
    ...eventColumns,
    professor: field("Professor", teacher),
    turno: timeColumns.turno,
    hora: timeColumns.hora,
    fim: field("Fim", label),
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
    return segments([...lessons, ...visits]);
  },
};
