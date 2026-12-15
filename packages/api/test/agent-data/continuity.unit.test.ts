import assert from "node:assert/strict";
import { it } from "node:test";
import { validateFacts, projectFacts, type JsonValue } from "../../src/agent-data/index.js";
import { staff } from "../support/catalog-probes.js";

const renewal = "rematricula.alunos";
const material = "material.alunos";
const situation = "situacao_rematricula";
const book = "situacao_material";
const target = "campanha";
const filters = [{ column: "tipo_cobranca", operator: "eq", value: "MATERIAL" }];
const identity = { client: "chat", staffUser: staff("ADMIN") } as const;
type Example = [string, string[], Record<string, JsonValue>?];
const renewalCases: Example[] = [
  ["Quantos confirmaram por campanha?", [target, situation]],
  [
    "Taxa de rematrícula por turma e estágio",
    ["turma", "estagio", situation],
    { expressions: [{ as: "taxa", expr: { fn: "share", args: [renewal] } }] },
  ],
  ["Quantos ainda não renovaram por turma?", ["turma", situation]],
  ["Quem está pendente por turma?", ["turma", situation, "aluno"]],
  ["Qual o estágio proposto por turma?", ["turma", "estagio_destino"]],
  ["Quantos elegíveis por faixa?", ["faixa_etaria"]],
  ["Quantos renovaram por mês?", ["data_renovacao", situation]],
  ["Quantos não continuam por vencimento na virada?", ["contrato_vence_na_virada", situation]],
  [
    "Como variou a rematrícula entre semestres?",
    [target, situation],
    { expressions: [{ as: "variacao", expr: { fn: "pct_change", args: [renewal] } }] },
  ],
  [
    "Qual a situação no primeiro semestre de 2026?",
    [situation],
    { period: { from: "2026-01", to: "2026-06" } },
  ],
];
const materialCases: Example[] = [
  ["Quantos compraram o próximo livro?", [book]],
  ["Material pendente por turma", ["turma", book]],
  ["Quantos repetem o estágio por semestre?", ["semestre", book]],
  ["Quantos chegaram ao fim da trilha?", [book]],
  ["Qual a situação por próximo estágio?", ["estagio", book]],
  ["Quem ainda precisa comprar?", ["aluno", book]],
  ["Quantos alunos por turma e livro?", ["turma", "estagio"]],
  [
    "Qual a participação de cada situação por turma?",
    ["turma", book],
    { expressions: [{ as: "taxa", expr: { fn: "share", args: [material] } }] },
  ],
  ["Receita de material por estágio", ["estagio"], { measures: ["parcela.previsto"], filters }],
  [
    "Alunos por livro e receita de material por turma",
    ["turma"],
    { measures: [material, "parcela.previsto"], filters },
  ],
];
for (const [measure, examples] of [
  [renewal, renewalCases],
  [material, materialCases],
] as const) {
  for (const [question, groupBy, extra] of examples) {
    void it(question, () => {
      const expected = { dataset: "recebiveis", measures: [measure], groupBy, ...extra };
      assert.deepEqual(validateFacts(identity, expected), { filters: [], limit: 500, ...expected });
    });
  }
  for (const groupBy of [[], ["turma"], ["aluno"]]) {
    void it("projects one student safely for " + measure + " by " + groupBy.join(","), () => {
      const request = validateFacts(identity, {
        dataset: "recebiveis",
        measures: [measure],
        groupBy,
      });
      assert.ok(request);
      const views = [];
      for (const secret of ["Exemplo A", "Exemplo B"]) {
        const result = projectFacts(request, [
          {
            [measure]: 1,
            turma: secret,
            _modelClass: "Turma E1",
            aluno: secret,
            aluno_id: secret,
            notes: secret,
          },
        ]);
        assert.equal(result.status, "ok");
        assert.ok(!JSON.stringify(result.model).includes(secret));
        views.push(JSON.stringify(result.model));
        assert.deepEqual(result.model.rows, expectedRows(measure, groupBy));
      }
      assert.equal(views[0], views[1]);
    });
  }
}

void it("keeps the material queue separate from revenue and pedagogical access", () => {
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
    const actor = { client: "chat", staffUser: staff(role) } as const;
    const base = { dataset: "recebiveis", groupBy: ["turma"] };
    assert.equal(
      Boolean(validateFacts(actor, { ...base, measures: [renewal] })),
      role !== "TEACHER",
    );
    assert.equal(
      Boolean(validateFacts(actor, { ...base, measures: [material] })),
      role !== "TEACHER" && role !== "SECRETARY",
    );
    assert.equal(
      Boolean(validateFacts(actor, { ...base, measures: [material, "parcela.previsto"], filters })),
      role === "ADMIN" || role === "SYSTEM_ADMIN",
    );
    assert.equal(
      validateFacts(actor, { ...base, measures: [material], groupBy: [situation] }),
      null,
    );
    assert.equal(
      validateFacts(actor, { ...base, measures: ["parcela.previsto"], groupBy: [book] }),
      null,
    );
  }
});

function expectedRows(
  measure: string,
  groupBy: string[],
): Record<string, string | number>[] | undefined {
  if (groupBy.includes("aluno")) return undefined;
  return [{ [measure]: 1, ...(groupBy.includes("turma") ? { turma: "Turma E1" } : {}) }];
}

const renewalRequest = (measure: string, value: string): ReturnType<typeof validateFacts> =>
  validateFacts(identity, {
    dataset: "recebiveis",
    measures: [measure],
    groupBy: [],
    filters: [{ column: situation, operator: "eq", value }],
  });
void it("restricts the renewal status filter to renewal cohorts and closed values", () => {
  for (const status of ["Confirmou", "Não continua", "Pendente"])
    assert.ok(renewalRequest(renewal, status));
  assert.equal(renewalRequest(renewal, "Outro"), null);
  for (const measure of ["pendencia.total", "parcela.saldo", "aluno.total", material])
    assert.equal(renewalRequest(measure, "Confirmou"), null);
});
