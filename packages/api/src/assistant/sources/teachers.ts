import { saoPauloDateOnly, weekdayOf } from "@lazuli/domain";
import { teacherDirectory, weeklyTeachingHours } from "../../teachers/directory.js";
import {
  field,
  day,
  month,
  weekdays,
  weekdayNames,
  dateFields,
  teacher,
  quantity,
  limit,
  SourceError,
  type Source,
} from "./contract.js";

export const teachers: Source = {
  key: "lista_professores",
  subject: "professores",
  meaning:
    "Professor atual e carga semanal da grade sem exceções. A data é a de hoje, quando a grade foi consultada.",
  example: "turmas=2",
  date: { column: "data", basis: "snapshot", meaning: "Data da consulta da grade atual." },
  paths: ["teachers.directory"],
  capabilities: ["teacher-performance"],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    dia_semana: field("Dia da semana", weekdays),
    professor: field("Professor", teacher),
    turmas: field("Turmas", quantity("count")),
    horas_semanais: field("Horas semanais", quantity("hours")),
  },
  async query({ tx, now, references, personIds }) {
    const page = await teacherDirectory({
      database: tx,
      input: { search: "", page: 1, pageSize: limit + 1 },
      now,
    });
    if (page.total > limit)
      throw new SourceError("Mais de 5000 professores.", "read_too_many_rows");
    const ids = personIds?.get("professor");
    const rows = page.rows.filter((row) => !ids || ids.includes(row.id));
    const date = saoPauloDateOnly(now);
    return rows.map((row) => {
      return {
        ...dateFields(date),
        dia_semana: weekdayNames[weekdayOf(date)],
        professor: references.token(row.id),
        turmas: row.classes.length,
        horas_semanais: weeklyTeachingHours(row.classes),
      };
    });
  },
};
