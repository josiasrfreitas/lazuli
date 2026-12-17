import { saoPauloDateOnly, teachingMinutes, weekdayOf } from "@lazuli/domain";
import { timeOnly } from "../../class-records/data.js";
import { teacherDirectory } from "../../teachers/directory.js";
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

const minutesPerHour = 60;
export const teachers: Source = {
  key: "lista_professores",
  subject: "professores",
  meaning: "Professor atual por cadastro, carga semanal da grade atual, sem exceções.",
  example: "turmas=2",
  date: { column: "data", basis: "snapshot", meaning: "Cadastro do professor. Grade de hoje." },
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
    if (page.total > limit) throw new SourceError("Mais de 5000 professores.");
    const ids = personIds?.get("professor");
    const rows = page.rows.filter((row) => !ids || ids.includes(row.id));
    const users = await tx.user.findMany({
      where: { id: { in: rows.map((row) => row.id) } },
      select: { id: true, createdAt: true },
    });
    const dates = new Map(users.map((user) => [user.id, saoPauloDateOnly(user.createdAt)]));
    return rows.map((row) => {
      const date = dates.get(row.id);
      if (!date) throw new Error("Missing teacher registration");
      const minutes = row.classes
        .flatMap((group) => group.scheduleSlots)
        .reduce(
          (sum, slot) =>
            sum +
            teachingMinutes({
              startTime: timeOnly(slot.startTime),
              endTime: timeOnly(slot.endTime),
            }),
          0,
        );
      return {
        ...dateFields(date),
        dia_semana: weekdayNames[weekdayOf(date)],
        professor: references.token(row.id),
        turmas: row.classes.length,
        horas_semanais: minutes / minutesPerHour,
      };
    });
  },
};
