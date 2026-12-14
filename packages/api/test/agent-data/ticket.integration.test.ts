import assert from "node:assert/strict";
import { after, it } from "node:test";
import { sql, type RawBuilder } from "kysely";
import { db } from "@lazuli/db";
import { parcela, validateFacts } from "../../src/agent-data/index.js";
import { staff } from "../support/catalog-probes.js";

void after(() => db.$disconnect());

function metric(name: string): RawBuilder<number> {
  return parcela.measures.find((field) => field.name === name)!.expression;
}

void it("weights class ticket by distinct payer-months, including repeat payers and split charges", async () => {
  const request = validateFacts(
    { client: "chat", staffUser: staff("ADMIN") },
    {
      dataset: "recebiveis",
      groupBy: ["turma"],
      measures: ["parcela.previsto", "parcela.ticket"],
    },
  );
  assert.ok(request);
  // Reproduce the reviewed totals with synthetic charges and a duplicate payer in month one.
  const result = await sql`
    with samples(turma, months, n, cents) as (
      values ('Sem turma',17,1451,52461601), ('A',7,64,1411921), ('B',5,19,2101320)
    ), event as (
      select turma, date '2026-04-01' + ((i % months) * interval '1 month') as day,
        i / months as payer_id, case when i=0 then cents-n else 1 end as previsto
      from samples cross join lateral generate_series(0,n-1) i
      union all select turma, date '2026-04-01', 0, 1 from samples
    )
    select turma, ${metric("parcela.previsto")} as total, ${metric("parcela.ticket")} as ticket
    from event group by turma order by turma
  `.execute(db.$kysely);
  assert.deepEqual(result.rows, [
    { turma: "A", total: 14119.21, ticket: 220.61 },
    { turma: "B", total: 21013.2, ticket: 1105.96 },
    { turma: "Sem turma", total: 524616.01, ticket: 361.55 },
  ]);
});
