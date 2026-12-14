import assert from "node:assert/strict";
import { it } from "node:test";
import { projectFacts, validateFacts } from "../../src/agent-data/index.js";
import { staff } from "../support/catalog-probes.js";
const identity = { staffUser: staff("SYSTEM_ADMIN"), client: "chat" } as const;
const base = { dataset: "recebiveis", groupBy: ["grupo"], measures: ["pendencia.total"] };
void it("refuses historical periods, time axes, mixed facts and inaccessible queues as a whole", () => {
  for (const input of [
    { ...base, period: { from: "2026-01", to: "2026-01" } },
    { ...base, form: "line" },
    { ...base, groupBy: ["ano"] },
    { ...base, groupBy: ["mes"] },
    { ...base, groupBy: [], measures: ["pendencia.total", "matricula.ativos"] },
    { ...base, filters: [{ column: "situacao", operator: "eq", value: "PAID" }] },
    { ...base, filters: [{ column: "grupo", operator: "eq", value: "Inexistente" }] },
  ])
    assert.equal(validateFacts(identity, input), null);
  const lessons = {
    ...base,
    filters: [{ column: "grupo", operator: "eq", value: "Aulas sem registro" }],
  };
  assert.ok(validateFacts(identity, lessons));
  for (const role of ["COORDINATOR", "SECRETARY"] as const) {
    const session = { ...identity, staffUser: staff(role) };
    assert.equal(validateFacts(session, lessons), null);
    assert.ok(validateFacts(session, base));
  }
  assert.equal(validateFacts({ ...identity, staffUser: staff("TEACHER") }, base), null);
});
void it("shares small queue counts while keeping people and days local", () => {
  const request = validateFacts(identity, {
    ...base,
    measures: ["pendencia.total", "pendencia.dias_abertos"],
  });
  assert.ok(request);
  const result = projectFacts(request, [
    { grupo: "Score baixo", "pendencia.total": 7, "pendencia.dias_abertos": 31 },
    { grupo: "Turmas sem docente", "pendencia.total": 1, "pendencia.dias_abertos": 92 },
  ]);
  assert.equal(result.status, "ok");
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.model.rows, [
    { grupo: "Score baixo", "pendencia.total": 7 },
    { grupo: "Turmas sem docente", "pendencia.total": 1 },
  ]);
  assert.doesNotMatch(JSON.stringify(result.model), /dias_abertos|Dias em aberto/u);
  for (const name of ["aluno", "docente_responsavel"]) {
    const local = validateFacts(identity, { ...base, groupBy: [name] });
    assert.ok(local);
    const projected = projectFacts(local, [
      { [name]: "Pessoa de teste", [name + "_id"]: "local", "pendencia.total": 9 },
    ]);
    assert.equal(projected.status, "ok");
    assert.equal(projected.rows[0]?.[name], "Pessoa de teste");
    assert.equal(projected.model.rowCount, 0);
  }
});
