import assert from "node:assert/strict";
import { after, it } from "node:test";
import { sql } from "kysely";
import { db } from "@lazuli/db";
import { facts, validateFacts } from "../../src/agent-data/index.js";
import { predicate, AxisValueError } from "../../src/agent-data/query/filter.js";
import { staff } from "../support/catalog-probes.js";

void after(async () => db.$disconnect());
const identity = { client: "chat", staffUser: staff("ADMIN") } as const;
const population = sql`(values ('Água',2),('Azul',4),('Água',1)) as sample(label,n)`;
const expression = sql<string>`label`;
void it("partitions additive rows with every declared fact and axis before grouping", async () => {
  for (const fact of facts) {
    for (const { name: column } of fact.dimensions) {
      const domain = [{ [column]: "Água" }, { [column]: "Azul" }];
      const filters = [];
      for (const value of ["agua", "AZUL"]) {
        const filter = { column, operator: "in" as const, value: [value] };
        const request = validateFacts(identity, {
          dataset: "recebiveis",
          measures: [fact.measures[0]!.name],
          groupBy: [],
          filters: [filter],
        });
        assert.ok(request, fact.name + "." + column);
        filters.push(await predicate(db.$kysely, filter, expression, domain));
      }
      const [a, b] = filters;
      const result = await sql<{
        ok: boolean;
      }>`select sum(n) filter (where ${a}) + sum(n) filter (where ${b}) = sum(n) as ok from ${population}`.execute(
        db.$kysely,
      );
      assert.equal(result.rows[0]?.ok, true, fact.name + "." + column);
    }
  }
});
void it("rejects ambiguous and absent values with local alternatives", async () => {
  for (const value of ["manha", "outra"]) {
    await assert.rejects(
      predicate(db.$kysely, { column: "trilha", operator: "eq", value }, expression, [
        { trilha: "Manhã" },
        { trilha: "Manha" },
      ]),
      (error: unknown) => error instanceof AxisValueError && error.message.includes("Manhã"),
    );
  }
});
