import type { TransactionClient } from "@lazuli/db";
import { weekdayOf } from "@lazuli/domain";
import { dateOnly } from "../../class-records/data.js";
import { interventionScope } from "../../occurrences/data.js";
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
  type SourcePerson,
} from "./contract.js";

export async function interventionStaff(tx: TransactionClient): Promise<SourcePerson[]> {
  const staff = await tx.user.findMany({
    where: {
      deletedAt: null,
      OR: [
        { assignedInterventions: { some: { deletedAt: null } } },
        { pedagogicalFollowUps: { some: { deletedAt: null, intervention: { deletedAt: null } } } },
      ],
    },
    select: { id: true, name: true },
  });
  return staff.map((row) => ({ ...row, kind: "COLABORADOR" }));
}

export const interventions: Source = {
  key: "lista_intervencoes",
  subject: "intervenções",
  meaning: "Intervenção por data de realização, sem relato.",
  date: { column: "data", basis: "event", meaning: "Data de realização da intervenção." },
  example: "mes=2026-12",
  paths: ["interventions.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    dia_semana: field("Dia da semana", weekdays),
    intervencao: field("Intervenção", reference),
    aluno: field("Aluno", person),
    colaborador: field("Responsável", { ...teacher, people: interventionStaff }),
  },
  async query({ tx, actor, from, to, personIds, references, columns }) {
    // Keep both visible roles until the common filter can diagnose a misplaced person.
    const ids = [...(personIds?.values() ?? [])].flat();
    const rows = await tx.pedagogicalIntervention.findMany({
      where: {
        AND: [interventionScope({ staffUser: actor })],
        ...(ids.length > 0 && {
          OR: [
            { studentId: { in: ids } },
            ...(columns.has("colaborador") ? [{ responsibleId: { in: ids } }] : []),
          ],
        }),
        performedOn: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) },
      },
      select: { id: true, studentId: true, responsibleId: true, performedOn: true },
      orderBy: [{ performedOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });
    if (rows.length > limit)
      throw new SourceError(
        "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
        "read_too_many_rows",
      );
    return rows.map((row) => {
      const date = dateOnly(row.performedOn);
      return {
        ...dateFields(date),
        dia_semana: weekdayNames[weekdayOf(date)],
        intervencao: references.token(row.id),
        aluno: references.token(row.studentId),
        colaborador: columns.has("colaborador") ? references.token(row.responsibleId) : null,
      };
    });
  },
};
