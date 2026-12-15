import { saoPauloDateOnly } from "@lazuli/domain";
import {
  source,
  category,
  numeric,
  day,
  time,
  classCode,
  reference,
  person,
  clock,
  date,
} from "./school-table.js";
const weekdays = {
  MONDAY: "segunda-feira",
  TUESDAY: "terça-feira",
  WEDNESDAY: "quarta-feira",
  THURSDAY: "quinta-feira",
  FRIDAY: "sexta-feira",
  SATURDAY: "sábado",
  SUNDAY: "domingo",
};
const teacher = {
  professor_id: person("PROFESSOR"),
  professor: person("PROFESSOR", "professor_id"),
};
const group = { turma_id: reference("turma"), turma: classCode };
const slot = { dia: category, ordem_dia: numeric, inicio: time, fim: time };
function weekday(key: keyof typeof weekdays): { dia: string; ordem_dia: number } {
  return { dia: weekdays[key], ordem_dia: Object.keys(weekdays).indexOf(key) + 1 };
}

export const classes = source(
  "classes.list",
  ["semesterIds", "statuses", "teacherIds", "scheduleTypes", "formats", "stageIds"],
  30,
)((table) => [
  table(
    "turmas",
    "Turmas e ocupação hoje. Início usa ACTIVE, REGULAR e semestre vigente.",
    {
      ...group,
      semestre_id: reference("semestre"),
      semestre: category,
      inicio_semestre: day,
      fim_semestre: day,
      situacao: category,
      tipo: category,
      formato: category,
      estagio: category,
      estagio_nome: { type: "text", kind: "private" },
      trilha: category,
      ...teacher,
      capacidade: numeric,
      alunos: numeric,
      vagas: numeric,
    },
    ({ rows }) =>
      rows.map((row) => ({
        turma_id: row.id,
        turma: row.modelLabel,
        semestre_id: row.semesterId,
        semestre: row.semester.name,
        inicio_semestre: date(row.semester.startDate),
        fim_semestre: date(row.semester.endDate),
        situacao: row.status,
        tipo: row.scheduleType,
        formato: row.format,
        estagio: row.sharedStage?.internalCode ?? null,
        estagio_nome: row.sharedStage?.name ?? null,
        trilha: row.sharedStage?.track.name ?? null,
        professor_id: row.currentTeacher?.id ?? null,
        professor: row.currentTeacher?.name ?? null,
        capacidade: row.capacity,
        alunos: row.occupancy,
        vagas: Math.max(0, row.capacity - row.occupancy),
      })),
  ),
  table(
    "horarios_turmas",
    "Um horário por encontro semanal. Conte turmas distintas.",
    { turma_id: group.turma_id, ...slot },
    ({ rows }) =>
      rows.flatMap((row) =>
        row.scheduleSlots.map((s) => ({
          turma_id: row.id,
          ...weekday(s.weekday),
          inicio: clock(s.startTime),
          fim: clock(s.endTime),
        })),
      ),
  ),
]);
export const seats = source(
  "classes.openSeats",
  ["semesterId"],
  1,
)((table) => [
  table(
    "vagas",
    "Resumo do Início por semestre, turmas regulares ativas.",
    { semestre_id: reference("semestre"), turmas: numeric, vagas: numeric, ate_metade: numeric },
    (output, input) => [
      {
        semestre_id: input.semesterId,
        turmas: output.total,
        vagas: output.free,
        ate_metade: output.halfEmpty,
      },
    ],
  ),
]);
export const roster = source(
  "classes.roster",
  ["id", "situations"],
  12,
)((table) => [
  table(
    "matriculas",
    "Alunos de uma turma. CURRENT para vigentes.",
    {
      turma_id: group.turma_id,
      aluno_id: person("ALUNO"),
      aluno: person("ALUNO", "aluno_id"),
      entrada: day,
      saida: day,
      motivo_saida: category,
      media: numeric,
      frequencia: numeric,
    },
    ({ rows }, input) =>
      rows.map((row) => ({
        turma_id: input.id,
        aluno_id: row.studentId,
        aluno: row.student.fullName,
        entrada: date(row.entryDate),
        saida: row.exitDate ? date(row.exitDate) : null,
        motivo_saida: row.exitReason,
        media: row.gradeAverage,
        frequencia: row.attendancePercent,
      })),
  ),
]);
export const directory = source(
  "teachers.directory",
  [],
  30,
)((table) => [
  table("professores", "Professores do diretório.", teacher, ({ rows }) =>
    rows.map((row) => ({ professor_id: row.id, professor: row.name })),
  ),
  table(
    "turmas_professores",
    "Turmas atuais por professor.",
    { professor_id: teacher.professor_id, turma_id: group.turma_id },
    ({ rows }) =>
      rows.flatMap((row) => row.classes.map((c) => ({ professor_id: row.id, turma_id: c.id }))),
  ),
]);
export const agenda = source(
  "teachers.agenda",
  ["id"],
  12,
)((table) => [
  table(
    "agenda_professor",
    "Horário semanal de um professor.",
    { professor_id: teacher.professor_id, turma_id: group.turma_id, ...slot, minutos: numeric },
    ({ rows }, input) =>
      rows.map((row) => ({
        professor_id: input.id,
        turma_id: row.classId,
        ...weekday(row.weekday),
        inicio: row.startTime,
        fim: row.endTime,
        minutos: row.minutes,
      })),
  ),
]);
export const calendar = source(
  "calendar.academic.year",
  ["year"],
  40,
)((table) => [
  table(
    "semestres",
    "Semestres cadastrados.",
    { semestre_id: reference("semestre"), semestre: category, inicio: day, fim: day },
    ({ periods }) =>
      periods.map((p) => ({
        semestre_id: p.id,
        semestre: p.name,
        inicio: date(p.startDate),
        fim: date(p.endDate),
      })),
  ),
  table("dias_fechados", "Dias sem expediente no ano.", { data: day }, ({ closedDays }) =>
    closedDays.map((row) => ({ data: date(row.date) })),
  ),
  table("eventos", "Eventos escolares no ano.", { inicio: day, fim: day }, ({ events }) =>
    events.map((row) => ({
      inicio: saoPauloDateOnly(row.startsAt),
      fim: saoPauloDateOnly(row.endsAt),
    })),
  ),
  table(
    "interrupcoes",
    "Interrupções letivas no ano.",
    { inicio: day, fim: day, tipo: category },
    ({ interruptions }) =>
      interruptions.map((row) => ({
        inicio: date(row.fromDate),
        fim: date(row.throughDate),
        tipo: row.kind,
      })),
  ),
]);
