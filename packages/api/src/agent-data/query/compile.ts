import { sql, type RawBuilder } from "kysely";
import type { Row } from "../../catalog/definition.js";
import { MAX_GROUPS } from "../../catalog/datasets/receivables.js";
import { classAtDate, keys } from "../semantic/dimensions.js";
import type { Fact } from "../semantic/facts/index.js";
import type { FactScope } from "../semantic/facts/types.js";
import { canonical, type FactRequest } from "./request.js";
import { selectedFacts } from "./plan.js";
type Scope = Omit<FactScope, "request"> & { request: FactRequest };
function groups(request: FactRequest): Map<string, RawBuilder<string>> {
  const result = new Map<string, RawBuilder<string>>();
  for (const name of request.groupBy) {
    result.set(name, keys[canonical(name)]);
    if (name === "estagio") result.set("stage_id", sql<string>`coalesce(school.stage_id,'')`);
    if (name === "trilha") result.set("track_id", sql<string>`coalesce(school.track_id,'')`);
    if (name === "pagador") result.set("pagador_id", sql<string>`event.payer_id::text`);
    if (name === "aluno") result.set("aluno_id", sql<string>`student.id::text`);
  }
  return result;
}
function aggregate(fact: Fact, scope: Scope): RawBuilder<Row> {
  const { request } = scope;
  const dimensions = groups(request);
  const columns = [...dimensions].map(
    ([name, expression]) => sql`${expression} as ${sql.id(name)}`,
  );
  const projection = fact.measures
    .filter((item) => request.measures.includes(item.name))
    .map((item) => sql`${item.expression} as ${sql.id(item.name)}`);
  const where = [sql`true`];
  if (fact.name !== "parcela") where.push(sql`school.matches=1`);
  if (dimensions.has("aluno")) where.push(sql`student.id is not null`);
  if (request.period)
    where.push(
      sql`event.day>=${request.period.from + "-01"}::date and event.day<${request.period.to + "-01"}::date+interval '1 month'`,
    );
  const group = columns.length > 0 ? sql`group by ${sql.join([...dimensions.values()])}` : sql``;
  const source = fact.source(scope);
  const needClass =
    fact.name !== "parcela" ||
    ["turma", "estagio", "trilha", "faixa_etaria"].some((name) => dimensions.has(name));
  const school = needClass ? sql`cross join lateral (${classAtDate()}) school` : sql``;
  return sql<Row>`
    select ${sql.join([...columns, ...projection])}
    from ${source} left join "Student" student on student.id=event.student_id and student.deleted_at is null
    ${school} where ${sql.join(where, sql` and `)} ${group}
  `;
}

// Each operand already has at most one row per tuple. Ungrouped operands are scalar aggregates.
export async function readFacts(scope: Scope): Promise<Row[]> {
  const { request, db } = scope;
  const dimensions = [...groups(request).keys()].map((name) => sql.id(name));
  const using = dimensions.length > 0 ? sql`using (${sql.join(dimensions)})` : sql`on true`;
  const tables = selectedFacts(request).map(
    (fact) => sql`(${aggregate(fact, scope)}) as ${sql.id(fact.name)}`,
  );
  let joined = tables[0]!;
  // Billing filters restrict the visible tuples to keys with matching charges.
  const join = request.filters.length > 0 ? sql`left join` : sql`full join`;
  for (const next of tables.slice(1)) joined = sql`${joined} ${join} ${next} ${using}`;
  const order = dimensions.map((key) => sql`${key} asc`);
  if (request.sort) {
    const direction = request.sort.direction === "desc" ? sql`desc` : sql`asc`;
    order.unshift(sql`${sql.id(request.sort.column)} ${direction} nulls last`);
  }
  const sorting = order.length > 0 ? sql`order by ${sql.join(order)}` : sql``;
  const result = await sql<Row>`select * from ${joined} ${sorting} limit ${MAX_GROUPS + 1}`.execute(
    db,
  );
  return result.rows;
}
