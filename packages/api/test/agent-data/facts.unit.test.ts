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
  const rejected = projectFacts(request, [...rows, { turma: "extra", "parcela.previsto": 1 }]);
  assert.equal(rejected.status, "invalid");
  assert.equal(rejected.code, "too_many_groups");
  assert.match(rejected.message, /500.*filtro/u);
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
void it("shares small months and summarizes the whole result before limiting", () => {
  const request = validateFacts(
    { client: "chat", staffUser: staff("ADMIN") },
    { dataset: "recebiveis", groupBy: ["mes"], measures: ["chamada.presencas"], limit: 1 },
  );
  assert.ok(request);
  const first = { mes: "2026-01", "chamada.presencas": 8 };
  const eligible = projectFacts(request, [first]);
  assert.equal(eligible.status, "ok");
  assert.deepEqual(eligible.model.rows, [{ mes: "2026-01", "chamada.presencas": 8 }]);
  const mixed = projectFacts(request, [first, { mes: "2026-02", "chamada.presencas": 9 }]);
  assert.equal(mixed.status, "ok");
  assert.deepEqual(mixed.model.rows, [first]);
  assert.equal(mixed.model.rowCount, 2);
});

void it("projects single-person snapshots and configured categories without hidden keys", () => {
  const identity = { client: "chat", staffUser: staff("ADMIN") } as const;
  for (const [measure, axis, label] of [
    ["aluno.total", "turma", "Turma E1"],
    ["aluno.total", "situacao_turma", "Em turma"],
    ["interessado.alunos", "estagio", "Básico"],
    ["matricula.ativos", "trilha", "Regular"],
  ] as const) {
    const request = validateFacts(identity, {
      dataset: "recebiveis",
      groupBy: [axis],
      measures: [measure],
    });
    assert.ok(request);
    const visible = { [axis]: label, [measure]: 1 };
    const views = [];
    for (const secret of ["privado A", "privado B"]) {
      const result = projectFacts(request, [
        {
          ...visible,
          _modelClass: label,
          aluno_id: secret,
          stage_id: secret,
          track_id: secret,
          notes: secret,
        },
      ]);
      assert.equal(result.status, "ok");
      assert.deepEqual(result.model.rows, [visible]);
      assert.equal(result.model.columns[1]?.sum, undefined);
      views.push(result.model);
    }
    assert.deepEqual(views[0], views[1]);
  }
});

void it("projects a single aggregate expression while auditing only its structure", async () => {
  const { executeChatDataset } = await import("../../src/agent-data/index.js");
  const access = staff("ADMIN");
  const input = {
    dataset: "recebiveis",
    groupBy: [],
    measures: ["parcela.previsto"],
    expressions: [{ as: "metade", expr: { fn: "div", args: ["parcela.previsto", 2] } }],
  };
  const request = validateFacts({ client: "chat", staffUser: access }, input);
  assert.ok(request);
  const row = { "parcela.previsto": 246, metade: 123 };
  const calls: import("../../src/agent-data/exposure/audit.js").ReadAudit[] = [];
  const result = await executeChatDataset(
    { access, read: () => Promise.resolve(projectFacts(request, [row])) },
    { input, calls, simulate: false },
  );
  assert.ok("rows" in result.forModel);
  assert.deepEqual(result.forModel.rows, [row]);
  assert.equal(result.forModel.columns[1]?.sum, undefined);
  assert.deepEqual(calls[0]?.input, {
    dataset: "recebiveis",
    groupBy: [],
    measures: input.measures,
    dataClasses: ["revenue-totals"],
    filters: [],
    limit: 500,
    hasPeriod: false,
    rowCount: 1,
    expressions: [{ fn: "div", args: ["string", "number"] }],
  });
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

void it("explains rejected queries without echoing the requested axis", async () => {
  const { executeChatDataset } = await import("../../src/agent-data/index.js");
  const base = { dataset: "recebiveis", measures: ["parcela.previsto"], groupBy: [] };
  for (const [code, changes] of [
    ["unknown_axis", { groupBy: ["segredo"] }],
    ["invalid_period", { period: { from: "2026-07", to: "2026-01" } }],
    ["measure_needs_axis", { measures: ["ticket"] }],
    ["not_permitted", {}],
  ] satisfies [string, Record<string, import("../../src/catalog/definition.js").JsonValue>][]) {
    const result = await executeChatDataset(
      { access: staff(code === "not_permitted" ? "TEACHER" : "ADMIN"), read: undefined },
      { input: { ...base, ...changes }, calls: [], simulate: false },
    );
    assert.equal(result.forInterface.status, "invalid");
    assert.ok("code" in result.forModel);
    assert.equal(result.forModel.code, code);
    assert.equal(result.forInterface.message, result.forModel.message);
    assert.doesNotMatch(result.forModel.message, /segredo/u);
  }
});

void it("disambiguates portal names by semester without revealing them to the provider", async () => {
  const { classLabels } = await import("../../src/catalog/class-labels.js");
  const views = [];
  for (const privateName of ["Privado A", "Privado B"]) {
    const labels = classLabels(
      ["2026.1", "2026.2"].map((semester, index) => ({
        id: String(index),
        local: privateName,
        semester,
        model: "PPT-SEG-19:00",
      })),
    );
    assert.deepEqual(
      [...labels.values()].map((item) => item.local),
      [privateName + " · 2026.1", privateName + " · 2026.2"],
    );
    views.push([...labels.values()].map((item) => item.model));
  }
  assert.deepEqual(views[0], views[1]);
  assert.deepEqual(views[0], ["PPT-SEG-19:00", "PPT-SEG-19:00 · 2"]);
});
void it("keeps person paths local and rejects undeclared paths", () => {
  const identity = { staffUser: staff("ADMIN"), client: "chat" } as const;
  const query = { dataset: "recebiveis", measures: ["parcela.ticket"] };
  for (const path of ["turma.professor", "aluno.turma.professor", "aluno.contrato.pagador"]) {
    const request = validateFacts(identity, { ...query, groupBy: [path] });
    assert.ok(request);
    const result = projectFacts(request, [
      { [path]: "Privado", [path + "_id"]: "local", "parcela.ticket": 100 },
    ]);
    assert.equal(result.status, "ok");
    assert.equal(result.model.rows, undefined);
    assert.equal(result.rows[0]?.[path], "Privado");
  }
  assert.equal(
    validateFacts(identity, { ...query, groupBy: ["aluno.turma.estagio.trilha"] }),
    null,
  );
});

void it("orders local labels in Portuguese, keeps residuals last and respects requested ranks", () => {
  const request = validateFacts(
    { client: "chat", staffUser: staff("ADMIN") },
    { dataset: "recebiveis", groupBy: ["turma"], measures: ["parcela.previsto"] },
  );
  assert.ok(request);
  const rows = ["Sem turma", "Zulu", "Várias turmas", "Ágata"].map((turma, index) => ({
    turma,
    "parcela.previsto": 4 - index,
  }));
  const view = projectFacts(request, rows);
  assert.equal(view.status, "ok");
  assert.deepEqual(
    view.rows.map((row) => row.turma),
    ["Ágata", "Zulu", "Sem turma", "Várias turmas"],
  );
  const ranked = projectFacts(
    { ...request, sort: { column: "parcela.previsto", direction: "desc" }, limit: 2 },
    rows,
  );
  assert.equal(ranked.status, "ok");
  assert.deepEqual(
    ranked.rows.map((row) => row.turma),
    ["Sem turma", "Zulu"],
  );
});

void it("orders time before teacher labels and places residual teachers last within each month", () => {
  const request = validateFacts(
    { client: "chat", staffUser: staff("ADMIN") },
    { dataset: "recebiveis", groupBy: ["turma.professor", "mes"], measures: ["parcela.previsto"] },
  );
  assert.ok(request);
  const teachers = ["Vários professores", "Sem turma (sem professor)", "Zélia"];
  const view = projectFacts(request, [
    { mes: "2026-10", "turma.professor": "Ana" },
    ...teachers.map((name) => ({ mes: "2026-02", "turma.professor": name })),
  ]);
  assert.equal(view.status, "ok");
  assert.deepEqual(
    view.rows.map((row) => row["turma.professor"]),
    ["Zélia", "Sem turma (sem professor)", "Vários professores", "Ana"],
  );
});

void it("selects the limited groups before ordering the display and reports the partial result", () => {
  const request = validateFacts(
    { client: "chat", staffUser: staff("ADMIN") },
    { dataset: "recebiveis", groupBy: ["turma"], measures: ["parcela.previsto"], limit: 1 },
  );
  assert.ok(request);
  const rows = [
    { turma: "Sem turma", "parcela.previsto": 1 },
    { turma: "Zulu", "parcela.previsto": 2 },
  ];
  const view = projectFacts(request, rows);
  assert.equal(view.status, "ok");
  assert.deepEqual(view.rows, [{ turma: "Sem turma", "parcela.previsto": 1 }]);
  assert.equal(view.analysis?.truncated, true);
  assert.equal(view.model.rowCount, 2);
  assert.equal(view.model.truncated, true);
  assert.equal(rows[0]?.turma, "Sem turma");
});

for (const [axis, residuals] of [
  ["turma", ["Sem turma", "Várias turmas"]],
  ["turma.professor", ["Sem turma (sem professor)", "Sem professor", "Vários professores"]],
  ["turma.estagio", ["Sem turma", "Sem estágio", "Vários estágios"]],
  ["turma.estagio.trilha", ["Sem turma", "Sem trilha", "Várias trilhas"]],
  ["turma.semestre", ["Sem turma", "Vários semestres"]],
  ["turma.formato", ["Sem turma", "Vários formatos"]],
  ["turma.horario", ["Sem turma", "Sem horário", "Vários horários"]],
  ["pagador_contrato", ["Sem pagador", "Vários pagadores"]],
  ["estagio", ["Sem estágio", "Vários estágios"]],
  ["trilha", ["Sem trilha"]],
] as const) {
  void it("places every absence and ambiguity last for " + axis, () => {
    const request = validateFacts(
      { client: "chat", staffUser: staff("ADMIN") },
      { dataset: "recebiveis", groupBy: [axis], measures: ["parcela.previsto"] },
    );
    assert.ok(request);
    const view = projectFacts(
      request,
      [...residuals, "Zulu"].map((label) => ({ [axis]: label })),
    );
    assert.equal(view.status, "ok");
    assert.equal(view.rows[0]?.[axis], "Zulu");
  });
}

void it("suggests only authorized replacements for the complete query before limiting labels", async () => {
  const { executeChatDataset } = await import("../../src/agent-data/index.js");
  for (const measure of ["parcela.saldo", "parcela.parcelas"]) {
    const input = { dataset: "recebiveis", measures: [measure], groupBy: ["desconhecido"] };
    const plan = { access: staff("COORDINATOR"), read: undefined };
    const result = await executeChatDataset(plan, { input, calls: [], simulate: false });
    assert.equal(result.forInterface.status, "invalid");
    assert.equal(
      result.forInterface.message,
      "Agrupamento indisponível. Nesta consulta você pode agrupar por pagador.",
    );
    const blocked = await executeChatDataset(plan, {
      input: { ...input, sort: { column: "turma", direction: "asc" } },
      calls: [],
      simulate: false,
    });
    assert.equal(blocked.forInterface.status, "invalid");
    assert.equal(blocked.forInterface.message, "Agrupamento indisponível nesta consulta.");
  }
});
