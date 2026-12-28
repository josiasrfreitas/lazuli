import { isUnfinishedLesson } from "../../teachers/lesson-time.js";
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
    throw new SourceError(
      "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
      "read_too_many_rows",
    );
}
const minutes = quantity("minutes");
export const makeups: Source = {
  key: "lista_reposicoes",
  subject: "reposições",
  example: "a_agendar=true",
  date: { column: "data", basis: "event", meaning: "Data da aula perdida." },
  meaning:
    "Uma linha por falta confirmada (aula de origem). teve_agendamento inclui cancelados e datas futuras. com_presenca inclui reposição parcial. compensada exige todos os minutos. a_agendar indica minutos livres.",
  paths: ["appointments.absences", "appointments.list"],
  capabilities: [],
  columns: {
    ...eventColumns,
    ...timeColumns,
    aluno: field("Aluno", person),
    turma: field("Turma", classReference),
    aula: field("Aula", reference),
    matricula: field("Matrícula", reference),
    minutos_perdidos: field("Minutos da falta", minutes),
    minutos_repostos: field("Minutos repostos", minutes),
    minutos_agendados: field("Minutos agendados", minutes),
    minutos_livres: field("Minutos livres", minutes),
    minutos_por_realizar: field("Minutos por realizar", minutes),
    a_agendar: field("A agendar", flag),
    teve_agendamento: field("Já teve agendamento", flag),
    com_presenca: field("Com presença em reposição", flag),
    sem_chamada: field("Reposição encerrada sem chamada", flag),
    compensada: field("Compensada", flag),
  },
  async query({ tx, now, from, to, references, personIds }) {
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
      select: {
        id: true,
        classSessionId: true,
        makeupCoverages: {
          where: { deletedAt: null, appointment: { deletedAt: null, scheduledAt: { lte: now } } },
          select: { appointment: { select: { status: true, date: true, endTime: true } } },
        },
      },
    });
    const lessons = new Map(links.map((item) => [item.id, item]));
    return page.rows.map((row) => {
      const link = lessons.get(row.id);
      const lesson = link?.classSessionId;
      const bookings = link?.makeupCoverages ?? [];
      return {
        ...eventDate(row.date),
        ...clock(row.startTime),
        aluno: references.token(row.studentId),
        turma: references.token(row.classId),
        aula: lesson ? references.token(lesson) : null,
        matricula: references.token(row.enrollmentId),
        minutos_perdidos: row.duration,
        minutos_repostos: row.compensated,
        minutos_agendados: row.reserved,
        minutos_livres: row.available,
        minutos_por_realizar: row.reserved + row.available,
        a_agendar: row.available > 0,
        teve_agendamento: bookings.length > 0,
        com_presenca: bookings.some(({ appointment }) => appointment.status === "ATTENDED"),
        sem_chamada: bookings.some(
          ({ appointment }) =>
            appointment.status === "SCHEDULED" && !isUnfinishedLesson(appointment, now),
        ),
        compensada: row.compensated >= row.duration,
      };
    });
  },
};
