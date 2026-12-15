import assert from "node:assert/strict";
import { it } from "node:test";
import { projectFacts, validateFacts } from "../../src/agent-data/index.js";
import { staff } from "../support/catalog-probes.js";
import { consultDataset, datasetPlan } from "../../src/chat/dataset.js";
import { memoryChatStore } from "../support/chat-test-support.js";
import type { JsonValue } from "../../src/catalog/definition.js";
import type { TransactionClient } from "@lazuli/db";

const identity = { staffUser: staff("ADMIN"), client: "chat" } as const;
const input = { dataset: "recebiveis", measures: ["matricula.ativos"], groupBy: ["estagio"] };
void it("names enrollment in the title and column and keeps exclusions local", () => {
  const request = validateFacts(identity, input)!;
  const result = projectFacts({ ...request, excludedStudents: 10 }, [
    { estagio: "A", "matricula.ativos": 222 },
  ]);
  assert.strictEqual(result.status, "ok");
  assert.equal(result.analysis?.measures[0]?.label, "Alunos com matrícula vigente");
  assert.equal(result.columns[1]?.label, "Alunos com matrícula vigente");
  assert.equal(result.analysis?.excludedStudents, 10);
  assert.ok(!JSON.stringify(result.model).includes("excludedStudents"));
});
async function readPlan(question: string, query: Record<string, JsonValue>): Promise<JsonValue[]> {
  const store = memoryChatStore();
  const reads: JsonValue[] = [];
  store.dataset = (scope, raw) => {
    assert.equal(scope.staffUser, identity.staffUser);
    reads.push(raw);
    return Promise.resolve({ status: "error" });
  };
  store.readTool = async (read) =>
    read({
      period: {
        findFirst: ({ where }: { where: { endDate?: { lt?: Date } } }) =>
          Promise.resolve(
            where.endDate?.lt
              ? {
                  name: "2026.1",
                  startDate: new Date("2026-02-12"),
                  endDate: new Date("2026-06-15"),
                }
              : {
                  name: "2026.2",
                  startDate: new Date("2026-08-24"),
                  endDate: new Date("2027-02-08"),
                },
          ),
      },
    } as object as TransactionClient);
  const plan = datasetPlan({
    store,
    access: identity.staffUser,
    startedAt: new Date("2026-12-14T15:00:00Z"),
    messages: [{ role: "user", content: question }],
  });
  await consultDataset(plan, { input: query, calls: [], simulate: false });
  return reads;
}
for (const question of [
  "Quantos alunos com vínculo vigente estão ativos por turma?",
  "Quantos alunos ativos por turma, só os que têm vaga ocupada em uma turma hoje?",
  "E os ativos por turma?",
  "Alunos ativos por turma, exclua quem não tem turma",
]) {
  void it(question, async () => {
    const query = { ...input, groupBy: ["turma"] };
    assert.deepEqual(await readPlan(question, query), [query]);
  });
}
const revenue = { ...input, measures: ["parcela.previsto"], groupBy: ["mes"] };
for (const question of [
  "Apenas de outubro a novembro deste semestre",
  "De outubro a novembro de 2026",
]) {
  void it(question, async () => {
    const query = { ...revenue, period: { from: "2026-10", to: "2026-11" } };
    assert.deepEqual(await readPlan(question, query), [query]);
  });
}
for (const [semester, from, to] of [
  ["2026.2", "2026-08-24", "2027-02-08"],
  ["atual", "2026-08-24", "2027-02-08"],
  ["último", "2026-02-12", "2026-06-15"],
] as const) {
  void it("resolves semester " + semester, async () => {
    assert.deepEqual(await readPlan("Receita", { ...revenue, period: { semester } }), [
      { ...revenue, period: { from, to } },
    ]);
  });
}
void it("uses only complete months when explicitly selected", async () => {
  assert.deepEqual(
    await readPlan("Receita", { ...revenue, period: { semester: "atual", closedMonths: true } }),
    [{ ...revenue, period: { from: "2026-09", to: "2026-11" } }],
  );
});
for (const [measure, column, value, label] of [
  ["parcela.parcelas", "situacao", "OVERDUE", "Parcelas em atraso"],
  ["parcela.pagadores", "situacao", "OVERDUE", "Pagadores distintos com parcelas em atraso"],
  ["pendencia.total", "grupo", "Parcelas em atraso", "Pendências de atraso por contrato"],
] as const) {
  void it("distinguishes overdue counts for " + measure, () => {
    const request = validateFacts(identity, {
      ...input,
      measures: [measure],
      groupBy: [],
      filters: [{ column, operator: "eq", value }],
    });
    assert.ok(request);
    const result = projectFacts(request, []);
    assert.strictEqual(result.status, "ok");
    assert.equal(result.columns[0]?.label, label);
    assert.equal(result.analysis?.measures[0]?.label, label);
  });
}
for (const [measure, axis, label] of [
  ["aluno.total", "estagio", "Estágio do aluno"],
  ["aluno.total", "turma.estagio", "Estágio da turma"],
  ["interessado.total", "estagio", "Estágio solicitado"],
  ["material.alunos", "estagio", "Estágio do próximo livro"],
] as const) {
  void it("labels " + axis + " for " + measure, () => {
    const request = validateFacts(identity, { ...input, measures: [measure], groupBy: [axis] });
    assert.ok(request);
    const result = projectFacts(request, []);
    assert.strictEqual(result.status, "ok");
    assert.equal(result.columns[0]?.label, label);
    assert.equal(result.analysis?.dimensions[0]?.label, label);
  });
}

void it("distinguishes open installments still due this month from the full month", () => {
  const request = validateFacts(identity, {
    ...input,
    measures: ["parcela.saldo"],
    groupBy: [],
    filters: [{ column: "situacao", operator: "eq", value: "DUE_THIS_MONTH" }],
  });
  assert.ok(request);
  const result = projectFacts(request, []);
  assert.strictEqual(result.status, "ok");
  assert.deepEqual(result.analysis?.cuts, ["A vencer neste mês, sem vencidas"]);
});

void it("names a daily range by its actual dates", () => {
  const period = { from: "2026-08-24", to: "2027-02-08" };
  const result = projectFacts(validateFacts(identity, { ...revenue, period })!, []);
  assert.strictEqual(result.status, "ok");
  assert.strictEqual(result.period.kind, "semester");
  assert.equal(result.period.name, "24/08/2026 a 08/02/2027");
});
