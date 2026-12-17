import { saoPauloDateOnly, saoPauloMidnightToInstant, weekdayOf } from "@lazuli/domain";
import { interventionScope } from "../../occurrences/data.js";
import { interventionStaff } from "./interventions.js";
import {
  field,
  day,
  month,
  weekdays,
  weekdayNames,
  person,
  teacher,
  reference,
  limit,
  SourceError,
  dateFields,
  type Source,
} from "./contract.js";

function midnight(date: string, offset = 0): Date {
  const civil = new Date(date);
  return saoPauloMidnightToInstant({
    year: civil.getUTCFullYear(),
    monthIndex: civil.getUTCMonth(),
    day: civil.getUTCDate() + offset,
  });
}
export const followUps: Source = {
  key: "lista_acompanhamentos",
  subject: "acompanhamentos",
  meaning: "Acompanhamento de intervenção pela data do registro, sem relato.",
  date: { column: "data", basis: "event", meaning: "Registro do acompanhamento em São Paulo." },
  example: "mes=2026-12",
  paths: ["interventions.byId"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    dia_semana: field("Dia da semana", weekdays),
    acompanhamento: field("Acompanhamento", reference),
    intervencao: field("Intervenção", reference),
    aluno: field("Aluno", person),
    colaborador: field("Registrado por", { ...teacher, people: interventionStaff }),
  },
  async query({ tx, actor, from, to, personIds, references, columns }) {
    // Keep both visible roles until the common filter can diagnose a misplaced person.
    const ids = [...(personIds?.values() ?? [])].flat();
    const rows = await tx.pedagogicalFollowUp.findMany({
      where: {
        deletedAt: null,
        intervention: interventionScope({ staffUser: actor }),
        ...(ids.length > 0 && {
          OR: [
            { intervention: { studentId: { in: ids } } },
            ...(columns.has("colaborador") ? [{ recordedById: { in: ids } }] : []),
          ],
        }),
        createdAt: { ...(from && { gte: midnight(from) }), ...(to && { lt: midnight(to, 1) }) },
      },
      select: {
        id: true,
        interventionId: true,
        recordedById: true,
        createdAt: true,
        intervention: { select: { studentId: true } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit + 1,
    });
    if (rows.length > limit)
      throw new SourceError(
        "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
        "read_too_many_rows",
      );
    return rows.map((row) => {
      const date = saoPauloDateOnly(row.createdAt);
      return {
        ...dateFields(date),
        dia_semana: weekdayNames[weekdayOf(date)],
        acompanhamento: references.token(row.id),
        intervencao: references.token(row.interventionId),
        aluno: references.token(row.intervention.studentId),
        colaborador: columns.has("colaborador") ? references.token(row.recordedById) : null,
      };
    });
  },
};
