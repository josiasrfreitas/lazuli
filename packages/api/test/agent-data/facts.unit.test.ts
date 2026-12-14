import assert from "node:assert/strict";
import { it } from "node:test";
import { runDataset } from "@lazuli/api";
import { facts, terms, validateFacts, projectFacts } from "../../src/agent-data/index.js";
import { staff, unreachableDatabase } from "../support/catalog-probes.js";

void it("declares one definition per field and all business terms", () => {
  assert.equal(Object.keys(terms).length, 20);
  assert.equal(terms.Rematrícula.status, "decidido pelo dono em 14/12/2026");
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
  assert.equal(atLimit.analysis?.truncated, true);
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
void it("applies the pedagogical and financial screen permissions to every selected measure", () => {
  const base = {
    dataset: "recebiveis",
    groupBy: ["turma"],
    measures: ["chamada.frequencia", "matricula.ativos"],
  };
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
    const identity = { client: "chat", staffUser: staff(role) } as const;
    assert.equal(Boolean(validateFacts(identity, base)), role !== "TEACHER");
    assert.equal(
      Boolean(
        validateFacts(identity, { ...base, measures: [...base.measures, "parcela.previsto"] }),
      ),
      role === "ADMIN" || role === "SYSTEM_ADMIN",
    );
    assert.equal(
      Boolean(
        validateFacts(identity, { ...base, groupBy: ["pagador"], measures: ["parcela.saldo"] }),
      ),
      role !== "SECRETARY" && role !== "TEACHER",
    );
    assert.equal(
      validateFacts(identity, {
        ...base,
        expressions: [{ as: "oculta", expr: "parcela.previsto" }],
      }),
      null,
    );
  }
});

void it("checks fact membership and all ten expression functions against selected fields", () => {
  const identity = { client: "chat", staffUser: staff("ADMIN") } as const;
  const base = {
    dataset: "recebiveis",
    facts: ["parcela"],
    groupBy: ["mes"],
    measures: ["parcela.previsto"],
  };
  for (const fn of [
    "sum",
    "avg",
    "min",
    "max",
    "median",
    "count",
    "count_distinct",
    "share",
    "div",
    "pct_change",
  ]) {
    const args = fn === "div" ? ["parcela.previsto", 2] : ["parcela.previsto"];
    const expressions = [{ as: "valor", expr: { fn, args } }];
    assert.ok(validateFacts(identity, { ...base, expressions }), fn);
    assert.equal(validateFacts(identity, { ...base, expressions, facts: ["chamada"] }), null);
  }
  for (const expr of [
    { fn: "sum", args: ["chamada.presencas"] },
    { fn: "sum", args: ["parcela.previsto", 2] },
    { fn: "sql", args: ["parcela.previsto"] },
  ]) {
    assert.equal(validateFacts(identity, { ...base, expressions: [{ as: "valor", expr }] }), null);
  }
});
void it("checks every contributing population before limiting the provider projection", () => {
  const request = validateFacts(
    { client: "chat", staffUser: staff("ADMIN") },
    { dataset: "recebiveis", groupBy: ["mes"], measures: ["chamada.presencas"], limit: 1 },
  );
  assert.ok(request);
  const first = { mes: "2026-01", "chamada.presencas": 8, _size: 5 };
  const eligible = projectFacts(request, [first]);
  assert.equal(eligible.status, "ok");
  assert.deepEqual(eligible.model.rows, [{ mes: "2026-01", "chamada.presencas": 8 }]);
  const mixed = projectFacts(request, [
    first,
    { mes: "2026-02", "chamada.presencas": 9, _size: 4 },
  ]);
  assert.equal(mixed.status, "ok");
  assert.equal(mixed.model.rows, undefined);
  assert.equal(mixed.model.rowCount, 0);
});

void it("passes structured relationship intent and the suggested form to the local answer", () => {
  const request = validateFacts(
    { client: "chat", staffUser: staff("ADMIN") },
    {
      dataset: "recebiveis",
      groupBy: ["turma"],
      measures: ["parcela.previsto", "chamada.frequencia"],
      form: "scatter",
      relationship: true,
    },
  );
  assert.ok(request);
  const result = projectFacts(request, []);
  assert.equal(result.status, "ok");
  assert.equal(result.analysis?.form, "scatter");
  assert.equal(result.analysis?.relationship, true);
});
