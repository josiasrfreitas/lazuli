import { sql } from "kysely";
import { dimensions } from "../semantic/dimensions.js";
import { measures, type FactMeasure } from "../semantic/facts/index.js";
import { aggregation, compileExpressions } from "./expressions/index.js";
import { canonical, type FactRequest } from "./request.js";

type PartialColumn = { measure: FactMeasure; expression: ReturnType<typeof sql>; name: string };
const partitions = new Map([
  ["professor", "professor_id"],
  ["aluno", "aluno_id"],
  ["docente_responsavel", "docente_responsavel_id"],
  ["pagador", "pagador_id"],
  ["estagio", "stage_id"],
  ["trilha", "track_id"],
]);
const raw = {
  "pagamento.recebido": null,
  "pagamento.pagamentos": sql`event.entry_id`,
  "pagamento.pagadores_distintos": sql`event.paid_by`,
  "pendencia.total": null,
  "pendencia.dias_abertos": sql`event.days`,
  "pendencia.alunos_afetados": sql`event.student_id`,
  "parcela.taxa_recebimento": null,
  "parcela.previsto": sql`event.previsto`,
  "parcela.saldo": sql`event.saldo`,
  "parcela.parcelas": sql`event.installment_id`,
  "parcela.pagadores": sql`event.payer_id`,
  "chamada.presencas": sql`event.presente`,
  "chamada.marcacoes": sql`event.mark_id`,
  "rematricula.alunos": sql`event.student_id`,
  "material.alunos": sql`event.student_id`,
  "matricula.ativos": sql`event.student_id`,
  "aluno.total": sql`event.student_id`,
  "interessado.total": sql`event.id`,
  "interessado.alunos": sql`(event.stage_id,coalesce(event.student_id,event.id))`,
  "chamada.frequencia": null,
  "parcela.ticket": null,
} satisfies Record<FactMeasure["name"], ReturnType<typeof sql> | null>;

export function calculations(input: FactRequest): {
  partials: PartialColumn[];
  columns: Extract<ReturnType<typeof compileExpressions>, { status: "ok" }>["columns"];
} | null {
  const partials: PartialColumn[] = [];
  if (!input.expressions) return { partials, columns: [] };
  const selected = measures.filter((metric) => input.measures.includes(metric.name));
  const result = compileExpressions(
    {
      measures: selected,
      dimensions: input.groupBy.map((name) => {
        const field = dimensions.find((axis) => axis.name === canonical(name))!;
        return {
          ...field,
          name,
          partitionKey: field.localOnly ? name + "_id" : (partitions.get(name) ?? name),
        };
      }),
      // Compute aggregates before the join. Each joined tuple has exactly one value per operand.
      resolve(name, fn) {
        const measure = selected.find((metric) => metric.name === name)!;
        const key = measure.name;
        if (key === "pagamento.recebido") return;
        if (fn === measure.aggregation) {
          const value = sql`max(${sql.id(name)})::numeric`;
          return measure.unit === "ratio" ? sql`(${value}/100)` : value;
        }
        const column = raw[key];
        if (!column || fn === "ratio") return;
        const alias = "_operand" + String(partials.length);
        const { fragment } = aggregation({ column, fn });
        partials.push({ measure, expression: fragment, name: alias });
        const value = sql`max(${sql.id(alias)})::numeric`;
        return measure.unit === "money" && fn !== "count" && fn !== "count_distinct"
          ? sql`(${value}/100)`
          : value;
      },
    },
    input,
  );
  if (
    result.status !== "ok" ||
    result.columns.some(
      (column) =>
        dimensions.some((axis) => axis.name === column.as || axis.name + "_id" === column.as) ||
        ["stage_id", "track_id", "semester_number", "origem", "constructor", "prototype"].includes(
          column.as,
        ),
    )
  )
    return null;
  return { partials, columns: result.columns };
}
