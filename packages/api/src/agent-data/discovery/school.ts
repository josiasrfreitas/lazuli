import { sql } from "kysely";
import type { TransactionClient } from "@lazuli/db";
import type { StaffUser } from "../../trpc/context.js";
import { CATALOG_ITEMS } from "../../catalog/registry.js";
import { missingCapability } from "../../catalog/run.js";
import { validateFacts } from "../exposure/access.js";
import type { Fact } from "../semantic/facts/index.js";
import { available } from "./model-index.js";

export type SchoolDates = {
  current: string | null;
  next: string | null;
  since: Record<string, string | null>;
};

export function unavailableSubjects(access: StaffUser): string[] {
  return CATALOG_ITEMS.filter(
    (item) =>
      item.provenance.kind === "new-pending" &&
      !missingCapability({ staffUser: access, client: "chat" }, item.requires),
  ).map((item) => item.title);
}

type Scope = { db: TransactionClient["$kysely"]; today: string };
function coverage(fact: Fact, scope: Scope): ReturnType<typeof sql> {
  if (fact.name === "matricula")
    return sql`select min(e.entry_date)::text from "Enrollment" e join "Class" c on c.id=e.class_id where e.deleted_at is null and c.deleted_at is null and e.exit_reason is distinct from 'CORRECTION' and e.entry_date<=${scope.today}::date`;
  if (["chamada", "parcela", "pagamento", "rematricula"].includes(fact.name)) {
    const source = fact.source({ ...scope, request: { groupBy: [], filters: [] } });
    return sql`select min(event.day)::date::text from ${source}`;
  }
  return sql`select ${scope.today}::text`;
}

// Only metadata. Do not select semester names, raw event rows or individual identifiers.
export async function schoolDates(
  tx: TransactionClient,
  { access, today }: { access: StaffUser; today: string },
): Promise<SchoolDates> {
  const sources = available(access).sources.filter((fact) =>
    fact.measures.some((metric) =>
      validateFacts(
        { staffUser: access, client: "chat" },
        { dataset: "recebiveis", groupBy: [], measures: [metric.name] },
      ),
    ),
  );
  const dates = sources.map(
    (fact) => sql`${fact.name}::text,(${coverage(fact, { db: tx.$kysely, today })})`,
  );
  await tx.$executeRaw`SET LOCAL statement_timeout='2s'`;
  const result = await sql<SchoolDates>`
    with calendar as (select start_date,end_date,start_date::text||' a '||end_date::text as dates from "Semester" where deleted_at is null)
    select (select dates from calendar where ${today}::date between start_date and end_date order by start_date desc limit 1) as current,
    (select dates from calendar where start_date>${today}::date order by start_date limit 1) as next,
    json_build_object(${dates.length > 0 ? sql.join(dates) : sql``}) as since
  `.execute(tx.$kysely);
  return result.rows[0]!;
}
