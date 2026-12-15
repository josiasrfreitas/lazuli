import { sql, type AliasedExpression } from "kysely";
import type { Event, FactScope } from "./types.js";
import { measure } from "../definitions.js";
import { common, contract, classStatus, currentAge, entry } from "../dimensions.js";

function students({ db, today }: FactScope): AliasedExpression<Event, "event"> {
  return db
    .selectFrom("Student")
    .select([
      sql<string>`case when exists(select 1 from "Contract" c where c.student_id="Student".id and c.deleted_at is null) then 'Com contrato' else 'Sem contrato' end`.as(
        "contrato",
      ),
      "id as student_id",
      "birth_date",
      "created_at",
      sql<Date>`${today}::date`.as("day"),
      sql<null>`null::uuid`.as("enrollment_id"),
    ])
    .where("deleted_at", "is", null)
    .where("status", "=", "ACTIVE")
    .as("event");
}

export const aluno = {
  source: students,
  name: "aluno",
  dimensions: [
    ...common.filter((field) => field.kind !== "time" && field.name !== "faixa_etaria"),
    currentAge,
    classStatus,
    contract,
    entry,
  ],
  measures: [
    measure("aluno.total", [
      "administrative",
      "Alunos ativos hoje",
      "people",
      "count_distinct",
      "Cadastros ativos não excluídos hoje com ou sem turma, novos por entrada, sem período. Não agrupar por mês ou ano. A fila de primeira turma tem critérios próprios.",
      "São os alunos com cadastro ativo hoje. Entram mesmo sem turma.",
      sql<number>`count(distinct event.student_id)::int`,
      "igual à tela Início",
    ]),
  ],
} as const;
