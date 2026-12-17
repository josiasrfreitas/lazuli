import { sql, type AliasedExpression } from "kysely";
import type { FactScope } from "./types.js";
import { dimension, measure } from "../definitions.js";
import { currentAge, format, schedule, waiting } from "../dimensions.js";

function queue({ db, today }: FactScope): AliasedExpression<{ day: Date }, "event"> {
  return db
    .selectFrom("AdmissionCandidate as candidate")
    .leftJoin("Stage as stage", "stage.id", "candidate.stage_id")
    .select([
      "candidate.id",
      "candidate.student_id",
      "candidate.birth_date",
      "stage.id as stage_id",
      "stage.name as estagio",
      sql<Date>`${today}::date`.as("day"),
      sql<string>`case when schedule_type is null then 'Horário não informado' when schedule_type='PERSONALIZED' then 'Aguardando turma personalizada' else 'Aguardando turma regular' end`.as(
        "situacao",
      ),
      sql<string>`case schedule_type when 'REGULAR' then 'Regular' when 'VIP' then 'VIP' when 'PERSONALIZED' then 'Personalizado' else 'Não informado' end`.as(
        "horario",
      ),
      sql<string>`case format when 'IN_PERSON' then 'Presencial' when 'ONLINE' then 'Online' else 'Não informado' end`.as(
        "formato",
      ),
    ])
    .where("candidate.deleted_at", "is", null)
    .where("candidate.status", "=", "WAITING")
    .where("candidate.allocation_pending_at", "is not", null)
    .as("event");
}

export const interessado = {
  source: queue,
  name: "interessado",
  dimensions: [
    waiting,
    dimension("estagio", [
      "administrative",
      "Estágio solicitado",
      "category",
      "Estágio solicitado ou Sem estágio definido.",
      "igual à tela Demanda pedagógica",
    ]),
    schedule,
    format,
    currentAge,
  ],
  measures: [
    measure("interessado.total", [
      "administrative",
      "Registros na fila de interessados",
      "count",
      "count",
      "Registros não excluídos em espera com alocação pendente hoje, inclusive sem aluno. Sem histórico.",
      "É a quantidade de pedidos que ainda aguardam uma vaga. Entram também os de quem ainda não tem cadastro de aluno.",
      sql<number>`count(*)::int`,
      "igual à tela Pendências",
    ]),
    measure("interessado.alunos", [
      "administrative",
      "Pessoas distintas por estágio solicitado",
      "people",
      "count_distinct",
      "Fila atual de alocação, conta uma vez por estágio cada aluno ou interessado sem vínculo, com demanda regular por situacao.",
      "É a quantidade de pessoas que aguardam vaga em cada estágio. Cada aluno conta uma vez por estágio e cada pedido sem aluno vinculado conta separadamente.",
      sql<number>`count(distinct (event.stage_id,coalesce(event.student_id,event.id)))::int`,
      "igual à tela Demanda pedagógica",
    ]),
  ],
} as const;
