import { predicate } from "./filter.js";
import { firstDay, lastDay } from "../semantic/period.js";
import { sql, type RawBuilder } from "kysely";
import type { Row } from "../../catalog/definition.js";
import { MAX_GROUPS } from "../../catalog/datasets/receivables.js";
import { facts, measures, type Fact } from "../semantic/facts/index.js";
import { contractPayer, joinClassAttributes } from "../semantic/class-attributes.js";
import {
  classAttributes,
  ageToday,
  classAtDate,
  keys,
  dimensions as axes,
} from "../semantic/dimensions.js";
import type { FactScope } from "../semantic/facts/types.js";
import { canonical, type FactRequest } from "./request.js";
import { selectedFacts, isSnapshot } from "./plan.js";
import { calculations } from "./calculations.js";
export type OnAggregate = (fields: { axes: string[]; measures: string[] }) => void;
type Scope = Omit<FactScope, "request"> & {
  request: FactRequest;
};
const personIds = new Map([
  ["professor", sql<string>`attributes.professor_id`],
  ["pagador_contrato", sql<string>`contract_payer.id`],
]);
function groups(request: FactRequest): Map<string, RawBuilder<string>> {
  const result = new Map<string, RawBuilder<string>>();
  for (const name of request.groupBy) {
    result.set(name, keys[canonical(name)]);
    if (name === "semestre_alvo" || name === "campanha")
      result.set("semester_number", sql<string>`event.semester_number::text`);
    if (name === "docente_responsavel")
      result.set("docente_responsavel_id", sql<string>`event.teacher_id::text`);
    if (name === "estagio") result.set("stage_id", sql<string>`coalesce(school.stage_id,'')`);
    if (name === "trilha") result.set("track_id", sql<string>`coalesce(school.track_id,'')`);
    if (name === "pagador") result.set("pagador_id", sql<string>`event.payer_id::text`);
    const relation = personIds.get(canonical(name));
    if (relation) result.set(name + "_id", relation);
    if (name === "aluno") result.set("aluno_id", sql<string>`student.id::text`);
  }
  return result;
}
function relationshipDay(fact: Fact): RawBuilder<Date> {
  if (fact.name === "pagamento") return sql<Date>`event.payment_day`;
  if (fact.name === "rematricula") return sql<Date>`event.origin_end`;
  return sql<Date>`event.day`;
}

function aggregate(
  fact: Fact,
  scope: Scope & {
    predicates?: RawBuilder<unknown>[];
    probe?: FactRequest;
    partials: NonNullable<ReturnType<typeof calculations>>["partials"];
  },
): RawBuilder<Row> {
  const { request } = scope;
  const dimensions = factGroups(fact, scope.probe ?? request);
  const columns = [...dimensions].map(
    ([name, expression]) => sql`${expression} as ${sql.id(name)}`,
  );
  const projection = scope.probe
    ? []
    : fact.measures
        .filter((item) => request.measures.includes(item.name))
        .map((item) => sql`${item.expression} as ${sql.id(item.name)}`);
  for (const part of scope.partials) {
    if (fact.measures.some((metric) => metric.name === part.measure.name))
      projection.push(sql`${part.expression} as ${sql.id(part.name)}`);
  }
  // Keep snapshot positions server-side to account for filters, entity joins and limits.
  if (!scope.probe && fact.name === "pendencia")
    projection.push(sql`string_agg(event.position::text,',') as _positions`);
  const where = [sql`true`, ...(scope.predicates ?? [])];
  const status = request.filters.find((filter) => filter.column === "situacao_rematricula");
  if (status && fact.name === "rematricula")
    where.push(sql`event.situacao_rematricula=${status.value}`);
  const requiresEnrollment = needsEnrollment(fact);
  if (requiresEnrollment) where.push(sql`school.matches=1`);
  if (dimensions.has("aluno")) where.push(sql`student.id is not null`);
  if (request.period)
    where.push(
      sql`event.day between ${firstDay(request.period.from)}::date and ${lastDay(request.period.to)}`,
    );
  const group = columns.length > 0 ? sql`group by ${sql.join([...dimensions.values()])}` : sql``;
  const source = fact.source(scope);
  return sql<Row>`
    select ${sql.join([...columns, ...projection])}
    from ${source} left join "Student" student on student.id=event.student_id and student.deleted_at is null
    ${relationships(fact, request)} where ${sql.join(where, sql` and `)} ${group}
  `;
}

// Each operand already has at most one row per tuple. Ungrouped operands are scalar aggregates.
export async function readFacts(
  scope: Scope & { onAggregate?: OnAggregate | undefined },
): Promise<Row[]> {
  const { request, db } = scope;
  const dimensions = [...groups(request).keys()].map((name) => sql.id(name));
  const using = dimensions.length > 0 ? sql`using (${sql.join(dimensions)})` : sql`on true`;
  const sources = selectedFacts(request);
  const plan = calculations(request);
  if (!plan) throw new Error("Invalid expressions");
  const tables = [];
  for (const fact of sources) {
    const predicates = [];
    for (const filter of request.axisFilters ?? []) {
      const probe = { ...request, groupBy: [filter.column] };
      const expression = factGroups(fact, probe).get(filter.column)!;
      const domain = aggregate(fact, { ...scope, probe, partials: [] });
      const { rows } = await domain.execute(db);
      predicates.push(await predicate(db, filter, expression, rows));
    }
    tables.push(
      sql`(${aggregate(fact, { ...scope, predicates, partials: plan.partials })}) as ${sql.id(fact.name)}`,
    );
  }
  let joined = tables[0]!;
  // Billing filters restrict the visible tuples to keys with matching charges.
  const join = request.filters.length > 0 ? sql`left join` : sql`full join`;
  for (const next of tables.slice(1)) joined = sql`${joined} ${join} ${next} ${using}`;
  const projections = [sql`*`];
  let grouping = sql``;
  if (plan.columns.length > 0) {
    projections.splice(
      0,
      1,
      ...dimensions,
      ...(scope.pending ? [sql`max(_positions) as _positions`] : []),
      ...request.measures.map((name) => sql`max(${sql.id(name)}) as ${sql.id(name)}`),
      ...plan.columns.map((column) => sql`(${column.fragment})::float8 as ${sql.id(column.as)}`),
    );
    grouping = dimensions.length > 0 ? sql`group by ${sql.join(dimensions)}` : sql`group by ()`;
  }
  // Grouping and measure evaluation run together in one statement.
  scope.onAggregate?.({
    axes: request.groupBy.map((name) => axes.find((axis) => axis.name === canonical(name))!.label),
    measures: request.measures.map(
      (name) => measures.find((metric) => metric.name === name)!.label,
    ),
  });
  const result =
    await sql<Row>`select ${sql.join(projections)} from ${joined} ${grouping} ${orderBy(request, dimensions)} limit ${MAX_GROUPS + 1}`.execute(
      db,
    );
  return result.rows;
}

function orderBy(
  request: FactRequest,
  dimensions: ReturnType<typeof sql.id>[],
): ReturnType<typeof sql> {
  const order = dimensions.map((key) => sql`${key} asc`);
  if (request.sort) {
    const direction = request.sort.direction === "desc" ? sql`desc` : sql`asc`;
    order.unshift(sql`${sql.id(request.sort.column)} ${direction} nulls last`);
  }
  return order.length > 0 ? sql`order by ${sql.join(order)}` : sql``;
}

const pendingClass = sql<string>`coalesce(event.class_key,school.turma)`;
function pendingGroups(result: Map<string, RawBuilder<string>>): void {
  if (result.has("aluno.turma")) result.set("aluno.turma", pendingClass);
  if (result.has("turma")) result.set("turma", pendingClass);
  if (result.has("estagio")) {
    result.set("estagio", sql<string>`coalesce(event.stage_code,school.estagio,'Sem estágio')`);
    result.set("stage_id", sql<string>`coalesce(event.direct_stage_id::text,school.stage_id,'')`);
  }
}
function factGroups(fact: Fact, request: FactRequest): Map<string, RawBuilder<string>> {
  const dimensions = groups(request);
  if (fact.name === "material" && dimensions.has("estagio")) {
    dimensions.set("estagio", sql<string>`coalesce(event.book_code,'Sem próximo estágio')`);
    dimensions.set("stage_id", sql<string>`coalesce(event.book_stage::text,'')`);
  }

  if (fact.name === "pendencia") pendingGroups(dimensions);
  if (isSnapshot(fact) && dimensions.has("faixa_etaria")) dimensions.set("faixa_etaria", ageToday);
  if (fact.name === "interessado" && dimensions.has("estagio")) {
    dimensions.set("estagio", sql<string>`coalesce(event.estagio,'Sem estágio definido')`);
    dimensions.set("stage_id", sql<string>`coalesce(event.stage_id::text,'')`);
  }
  return dimensions;
}
function needsClass(fact: Fact, dimensions: ReadonlySet<string>): boolean {
  return (
    needsEnrollment(fact) ||
    (fact.name !== "interessado" &&
      (["turma", "estagio", "trilha", "situacao_turma"].some((name) => dimensions.has(name)) ||
        (!isSnapshot(fact) && dimensions.has("faixa_etaria"))))
  );
}
function needsEnrollment(fact: Fact): boolean {
  return fact.name === "matricula" || fact.name === "chamada";
}

function relationships(fact: Fact, request: FactRequest): ReturnType<typeof sql> {
  const axes = new Set(
    [...request.groupBy, ...(request.axisFilters ?? []).map((f) => f.column)].map((name) =>
      canonical(name),
    ),
  );
  const derived = classAttributes.some((axis) => axes.has(axis.name));
  const day = relationshipDay(fact);
  const membership = fact.name === "rematricula" ? "campaign" : "event";
  const payer = axes.has("pagador_contrato") ? contractPayer(day) : sql``;
  const attributes = derived
    ? joinClassAttributes(
        fact.name === "pendencia"
          ? sql`case when event.class_key is null then school.class_ids else array[event.class_id] end`
          : sql`school.class_ids`,
        day,
      )
    : sql``;
  const school =
    derived || needsClass(fact, axes)
      ? sql`cross join lateral (${classAtDate(day, membership)}) school`
      : sql``;
  return sql`${school} ${attributes} ${payer}`;
}

// Compare sets, since enrollment does not require an ACTIVE student record.
export async function countExcludedStudents(scope: Scope): Promise<number> {
  const ids = (name: "aluno" | "matricula"): RawBuilder<Row> => {
    const fact = facts.find((item) => item.name === name)!;
    const request: FactRequest = {
      dataset: "recebiveis",
      limit: 1,
      filters: [],
      groupBy: ["aluno"],
      measures: [fact.measures[0].name],
    };
    return aggregate(fact, { ...scope, request, partials: [] });
  };
  const result = await sql<{ total: number }>`
    select count(*)::int total from (
      select aluno_id from (${ids("aluno")}) active_students
      except select aluno_id from (${ids("matricula")}) enrolled
    ) excluded_students
  `.execute(scope.db);
  return result.rows[0]!.total;
}
