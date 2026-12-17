import { weekdayOf } from "@lazuli/domain";
import { listAbsences } from "../../appointments/absences.js";
import {
  category,
  dateFields,
  day,
  field,
  flag,
  label,
  limit,
  month,
  person,
  quantity,
  reference,
  classReference,
  SourceError,
  weekdayDisplay,
  weekdayLabels,
  weekdayNames,
  type Source,
} from "./contract.js";

const shifts = ["manhã", "tarde", "noite"] as const;
export const eventColumns = {
  data: field("Data", day),
  mes: field("Mês", month),
  dia_semana: field("Dia da semana", {
    ...category(weekdayLabels, weekdayDisplay),
    unit: "weekday",
  }),
};
export const timeColumns = {
  hora: field("Início", label),
  turno: field("Turno", category(shifts, { manhã: "Manhã", tarde: "Tarde", noite: "Noite" })),
};
export function eventDate(date: string): { data: string; mes: string | null; dia_semana: string } {
  return { ...dateFields(date), data: date, dia_semana: weekdayNames[weekdayOf(date)] };
}
export function clock(start: string): { hora: string; turno: string } {
  const hour = start.slice(0, "00:00".length);
  if (hour < "12:00") return { hora: hour, turno: shifts[0] };
  return { hora: hour, turno: hour < "18:00" ? shifts[1] : shifts[2] };
}
export function checkSize(count: number): void {
  if (count > limit)
    throw new SourceError("Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).");
}
const minutes = quantity("minutes");
export const makeups: Source = {
  key: "lista_reposicoes",
  subject: "reposições",
  example: "a_agendar=true",
  date: { column: "data", basis: "event", meaning: "Data da aula perdida." },
  meaning:
    "Falta por data da aula perdida com minutos agendados, realizados e pendentes. a_agendar indica minutos ainda disponíveis; reserva não é compensação.",
  paths: ["appointments.absences"],
  capabilities: [],
  columns: {
    ...eventColumns,
    ...timeColumns,
    aluno: field("Aluno", person),
    turma: field("Turma", classReference),
    aula: field("Aula", reference),
    matricula: field("Matrícula", reference),
    minutos: field("Minutos da falta", minutes),
    agendados: field("Minutos agendados", minutes),
    realizados: field("Minutos realizados", minutes),
    pendentes: field("Minutos pendentes", minutes),
    a_agendar: field("A agendar", flag),
    compensada: field("Compensada", flag),
  },
  async query({ tx, from, to, references, personIds }) {
    const page = await listAbsences(tx, {
      from: from ?? "0001-01-01",
      through: to ?? "9999-12-31",
      search: "",
      onlyOpen: false,
      page: 1,
      pageSize: limit + 1,
      studentIds: personIds?.get("aluno"),
    });
    checkSize(page.total);
    const links = await tx.attendance.findMany({
      where: { id: { in: page.rows.map((row) => row.id) } },
      select: { id: true, classSessionId: true },
    });
    const lessons = new Map(links.map((item) => [item.id, item.classSessionId]));
    return page.rows.map((row) => {
      const lesson = lessons.get(row.id);
      return {
        ...eventDate(row.date),
        ...clock(row.startTime),
        aluno: references.token(row.studentId),
        turma: references.token(row.classId),
        aula: lesson ? references.token(lesson) : null,
        matricula: references.token(row.enrollmentId),
        minutos: row.duration,
        agendados: row.reserved,
        realizados: row.compensated,
        pendentes: row.available,
        a_agendar: row.available > 0,
        compensada: row.compensated >= row.duration,
      };
    });
  },
};
