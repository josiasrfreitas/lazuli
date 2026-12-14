import assert from "node:assert/strict";
import { it } from "node:test";
import { runDataset } from "@lazuli/api";
import { facts, terms, validateFacts, projectFacts } from "../../src/agent-data/index.js";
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

void it("accepts six grouping dimensions and rejects seven, even with limit one", () => {
  const identity = { client: "chat", staffUser: staff("ADMIN") } as const;
  const groupBy = ["ano", "mes", "turma", "estagio", "trilha", "faixa_etaria"];
  const input = {
    dataset: "recebiveis",
    groupBy,
    measures: ["parcela.previsto", "chamada.frequencia"],
    limit: 1,
  };
  assert.deepEqual(validateFacts(identity, input)?.groupBy, groupBy);
  assert.equal(validateFacts(identity, { ...input, groupBy: [...groupBy, "aluno"] }), null);
});

void it("checks the 500-group ceiling before slicing to the requested limit", () => {
  const identity = { client: "chat", staffUser: staff("ADMIN") } as const;
  const request = validateFacts(identity, {
    dataset: "recebiveis",
    groupBy: ["turma"],
    measures: ["parcela.previsto"],
    limit: 1,
  });
  assert.ok(request);
  const rows = Array.from({ length: 500 }, (_value, index) => ({
    turma: String(index),
    "parcela.previsto": 1,
  }));
  const atLimit = projectFacts(request, rows);
  assert.equal(atLimit.status, "ok");
  assert.equal(atLimit.rows.length, 1);
  assert.equal(
    projectFacts(request, [...rows, { turma: "extra", "parcela.previsto": 1 }]).status,
    "invalid",
  );
});

void it("distinguishes the proposed indicators from similarly named screen metrics", () => {
  assert.match(terms["Aluno ativo"].description, /classTickets/u);
  assert.match(terms["Frequência bruta"].description, /hoje/u);
  assert.match(terms["Ticket médio por pagador"].description, /aluno/u);
  assert.match(terms.Receita.description, /vencimento/u);
  assert.match(terms.Inadimplência.description, /maturados/u);
  assert.match(terms["Origem do lead"].description, /ausente/u);
  assert.match(terms["Aprovado / reprovado / saiu"].description, /continuidade/u);
});

void it("restricts today's snapshots to administrative roles and refuses historical cuts", () => {
  for (const measure of ["aluno.total", "interessado.alunos", "interessado.total"]) {
    const input = { dataset: "recebiveis", groupBy: [], measures: [measure] };
    const admin = { client: "chat", staffUser: staff("ADMIN") } as const;
    for (const role of ["SECRETARY", "ADMIN", "COORDINATOR", "SYSTEM_ADMIN"] as const)
      assert.deepEqual(validateFacts({ ...admin, staffUser: staff(role) }, input)?.measures, [
        measure,
      ]);
    assert.equal(validateFacts({ ...admin, staffUser: staff("TEACHER") }, input), null);
    for (const fields of [
      { period: { from: "2020-01", to: "2020-01" } },
      { groupBy: ["mes"] },
      { groupBy: ["ano"] },
      { measures: [measure, "parcela.saldo"] },
    ])
      assert.equal(validateFacts(admin, { ...input, ...fields }), null);
  }
});
