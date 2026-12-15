import { sql, type RawBuilder } from "kysely";
import { measure } from "../definitions.js";
import { classAttributes, common, pendingAxes } from "../dimensions.js";
import type { FactScope } from "./types.js";

function source({
  pending,
  today,
  request,
}: FactScope): RawBuilder<import("../../../catalog/definition.js").Row> {
  if (!pending) throw new Error("Consulta indisponível.");
  const predicates = [sql`true`];
  if (request.groupBy.includes("docente_responsavel")) predicates.push(sql`teacher_id is not null`);
  for (const filter of request.filters) {
    switch (filter.column) {
      case "grupo":
      case "urgencia":
      case "idade_faixa":
      case "vencimento_mes": {
        predicates.push(sql`${sql.id(filter.column)}=${filter.value}`);
        break;
      }
      case "dias_abertos": {
        predicates.push(sql`days>${filter.value}`);
        break;
      }
      default: {
        throw new Error("Filtro inválido");
      }
    }
  }
  return sql`
    (select * from (select p.*, ${today}::date as day,null::uuid enrollment_id,
    case when days is null then 'Sem data' when days<=7 then '0–7' when days<=30 then '8–30'
    when days<=90 then '31–90' else '91+' end idade_faixa,
    teacher.name docente_responsavel,c.id::text class_key,st.internal_code stage_code,st.id direct_stage_id
    from jsonb_to_recordset(${JSON.stringify(pending.rows.map((row, position) => ({ ...row, position })))}::jsonb) p(position int,grupo text,urgencia text,days int,
    student_id uuid,teacher_id uuid,class_id uuid,stage_id uuid,vencimento_mes text)
    left join "User" teacher on teacher.id=p.teacher_id
    left join "Class" c on c.id=p.class_id
    left join "Stage" st on st.id=coalesce(p.stage_id,c.shared_stage_id)
    ) snapshot where ${sql.join(predicates, sql` and `)}) event
  `;
}
export const pendencia = {
  name: "pendencia",
  source,
  dimensions: [
    ...pendingAxes,
    ...classAttributes,
    ...common.filter((axis) => ["turma", "estagio", "aluno"].includes(axis.name)),
  ],
  measures: [
    measure("pendencia.total", [
      "administrative",
      "Itens das filas de pendências",
      "count",
      "count",
      "Um item atual das filas permitidas do Início, sem histórico ou série temporal",
      "É a quantidade de itens nas filas que você pode consultar hoje. Uma pessoa pode ter várias pendências.",
      sql<number>`count(*)::int`,
    ]),
    measure("pendencia.dias_abertos", [
      "administrative",
      "Dias em aberto",
      "count",
      "avg",
      "Dias em aberto com data conhecida (média ou máximo)",
      "É a média de dias que as pendências estão em aberto. Só entram as que têm data conhecida.",
      sql<number>`avg(event.days)::float8`,
    ]),
    measure("pendencia.alunos_afetados", [
      "administrative",
      "Alunos afetados",
      "people",
      "count_distinct",
      "Alunos distintos vinculados diretamente às pendências",
      "São os alunos ligados diretamente às pendências. Cada aluno conta uma vez, mesmo com várias pendências.",
      sql<number>`count(distinct event.student_id)::int`,
    ]),
  ],
} as const;
