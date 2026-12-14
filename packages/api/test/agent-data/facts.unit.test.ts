import assert from "node:assert/strict";
import { it } from "node:test";
import { runDataset } from "@lazuli/api";
import { facts, terms, validateFacts } from "../../src/agent-data/index.js";
import { staff, unreachableDatabase } from "../support/catalog-probes.js";

void it("declares one definition per field and all proposed business terms", () => {
  assert.equal(Object.keys(terms).length, 17);
  const measures = facts.flatMap((fact) => fact.measures.map((item) => item.name));
  assert.equal(new Set(measures).size, measures.length);
  for (const fact of facts) {
    for (const field of fact.measures) assert.ok(field.name.startsWith(fact.name + "."));
    assert.deepEqual(
      fact.dimensions.filter((field) => field.kind === "entity" && !field.localOnly),
      [],
    );
  }
});
void it("rejects unsupported dimensions, measures, periods and restricted combinations before reading", async () => {
  const base = {
    dataset: "recebiveis",
    groupBy: ["turma"],
    measures: ["parcela.previsto", "chamada.frequencia"],
  };
  const admin = { client: "chat", staffUser: staff("ADMIN"), db: unreachableDatabase } as const;
  for (const fields of [
    { groupBy: ["pagador"] },
    { groupBy: ["situacao"] },
    { measures: ["chamada.desconhecida"] },
    { measures: ["parcela.ticket"] },
    { groupBy: ["mes", "mes"] },
    { period: { from: "2020-02", to: "2020-01" } },
    { sort: { column: "matricula.ativos", direction: "asc" } },
  ]) {
    const result = await runDataset(admin, { ...base, ...fields });
    assert.equal(result.status, "invalid");
  }
  for (const role of ["TEACHER", "SECRETARY", "COORDINATOR"] as const) {
    assert.equal(validateFacts({ ...admin, staffUser: staff(role) }, base), null);
  }
  assert.deepEqual(validateFacts(admin, base)?.measures, base.measures);
});
