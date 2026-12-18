import { sql } from "kysely";
import { AttendanceStatus } from "@lazuli/db/prisma";
import { saoPauloDateOnly, weekdayOf } from "@lazuli/domain";
import { confirmedMarksThrough } from "../../attendance/confirmed-marks.js";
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
  reference,
  classReference,
  SourceError,
  weekdayNames,
  weekdays,
  type Source,
} from "./contract.js";

export function timeFields(hora: string): { hora: string; turno: string } {
  if (hora < "12:00") return { hora, turno: "manhã" };
  return { hora, turno: hora < "18:00" ? "tarde" : "noite" };
}
export const shift = field(
  "Turno",
  category(["manhã", "tarde", "noite"], { manhã: "Manhã", tarde: "Tarde", noite: "Noite" }),
);
export const attendance: Source = {
  key: "lista_presencas",
  subject: "presenças",
  meaning:
    "Presença ou falta registrada por aluno e aula confirmada, pela data da aula. Para frequência use só aulas até hoje.",
  example: "presente=false",
  date: {
    column: "data",
    basis: "event",
    meaning: "Data da aula até hoje, na turma da matrícula.",
  },
  paths: ["attendance.sessionRoster", "classes.sessions"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    dia_semana: field("Dia da semana", weekdays),
    hora: field("Hora", label),
    turno: shift,
    aluno: field("Aluno", person),
    matricula: field("Matrícula", reference),
    turma: field("Turma", classReference),
    aula: field("Aula", reference),
    situacao: field(
      "Situação",
      category(Object.values(AttendanceStatus), { PRESENT: "Presente", ABSENT: "Ausente" }),
    ),
    presente: field("Presente", flag),
  },
  async query({ tx, from, to, now, personIds, references }) {
    const today = saoPauloDateOnly(now);
    const ids = personIds?.get("aluno");
    if (ids?.length === 0) return [];
    let query = confirmedMarksThrough(tx.$kysely, to && to < today ? to : today);
    if (from) query = query.where("session.date", ">=", sql<Date>`${from}::date`);
    if (ids) query = query.where("enrollment.student_id", "in", ids);
    const rows = await query
      .select([
        "mark.status",
        "enrollment.student_id",
        "mark.enrollment_id",
        "session.class_id",
        "session.id",
        sql<string>`session.date::text`.as("day"),
        sql<string>`to_char(session.start_time,'HH24:MI')`.as("start"),
      ])
      .orderBy("session.date")
      .orderBy("mark.id")
      .limit(limit + 1)
      .execute();
    if (rows.length > limit)
      throw new SourceError(
        "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
        "read_too_many_rows",
      );
    return rows.map((row) => ({
      ...dateFields(row.day),
      dia_semana: weekdayNames[weekdayOf(row.day)],
      ...timeFields(row.start),
      aluno: references.token(row.student_id),
      matricula: references.token(row.enrollment_id),
      turma: references.token(row.class_id),
      aula: references.token(row.id),
      situacao: row.status,
      presente: row.status === "PRESENT",
    }));
  },
};
