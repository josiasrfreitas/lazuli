import assert from "node:assert/strict";
import { it } from "node:test";
import { projectFacts, validateFacts } from "../../src/agent-data/index.js";
import { staff } from "../support/catalog-probes.js";
import { alignQuestion } from "../../src/chat/align-question.js";

const identity = { staffUser: staff("ADMIN"), client: "chat" } as const;
const input = { dataset: "recebiveis", measures: ["matricula.ativos"], groupBy: ["estagio"] };
void it("names enrollment in the title and column and keeps exclusions local", () => {
  const request = validateFacts(identity, input)!;
  const result = projectFacts({ ...request, excludedStudents: 10 }, [
    { estagio: "A", "matricula.ativos": 222 },
  ]);
  assert.ok(result.status === "ok");
  assert.equal(result.analysis?.measures[0]?.label, "Alunos com matrícula vigente");
  assert.equal(result.columns[1]?.label, "Alunos com matrícula vigente");
  assert.equal(result.analysis?.excludedStudents, 10);
  assert.ok(!JSON.stringify(result.model).includes("excludedStudents"));
});
const calendar = (): Promise<{ from: string; to: string }> =>
  Promise.resolve({ from: "2026-08-24", to: "2027-02-08" });
const context = { today: "2026-12-14", resolve: calendar };
void it("resolves active students across school axes and preserves enrollment intent", async () => {
  for (const axis of ["estagio", "trilha", "turma"]) {
    const query = { ...input, groupBy: [axis] };
    const aligned = await alignQuestion(query, {
      ...context,
      question: "Quantos alunos ativos por " + axis + "?",
    });
    assert.deepEqual(validateFacts(identity, aligned)?.measures, ["aluno.total"]);
    assert.deepEqual(
      await alignQuestion(query, { ...context, question: "Ativos com matrícula por " + axis }),
      query,
    );
  }
});
void it("uses the school calendar for named semesters and closed months", async () => {
  const query = {
    period: { from: "2026-07", to: "2026-11" },
    measures: ["parcela.previsto"],
    groupBy: ["mes"],
  };
  assert.deepEqual(
    await alignQuestion(query, {
      ...context,
      question: "Só os meses completos já encerrados deste semestre",
    }),
    { ...query, period: { from: "2026-09", to: "2026-11" } },
  );
  assert.deepEqual(
    await alignQuestion(query, { ...context, question: "Receita do semestre 2026.2" }),
    { ...query, period: await calendar() },
  );
});

void it("distinguishes installments, payers and contract queue items", () => {
  for (const [measure, column, value, label] of [
    ["parcela.parcelas", "situacao", "OVERDUE", "Parcelas em atraso"],
    ["parcela.pagadores", "situacao", "OVERDUE", "Pagadores distintos com parcelas em atraso"],
    ["pendencia.total", "grupo", "Parcelas em atraso", "Pendências de atraso por contrato"],
  ] as const) {
    const request = validateFacts(identity, {
      ...input,
      measures: [measure],
      groupBy: [],
      filters: [{ column, operator: "eq", value }],
    });
    assert.ok(request);
    const result = projectFacts(request, []);
    assert.ok(result.status === "ok");
    assert.equal(result.columns[0]?.label, label);
    assert.equal(result.analysis?.measures[0]?.label, label);
  }
});
void it("keeps stage labels tied to the fact and relationship", () => {
  for (const [measure, axis, label] of [
    ["aluno.total", "estagio", "Estágio do aluno"],
    ["aluno.total", "turma.estagio", "Estágio da turma"],
    ["interessado.total", "estagio", "Estágio solicitado"],
    ["material.alunos", "estagio", "Estágio do próximo livro"],
  ] as const) {
    const request = validateFacts(identity, { ...input, measures: [measure], groupBy: [axis] });
    assert.ok(request);
    const result = projectFacts(request, []);
    assert.ok(result.status === "ok");
    assert.equal(result.columns[0]?.label, label);
    assert.equal(result.analysis?.dimensions[0]?.label, label);
  }
});

void it("distinguishes open installments still due this month from the full month", () => {
  const request = validateFacts(identity, {
    ...input,
    measures: ["parcela.saldo"],
    groupBy: [],
    filters: [{ column: "situacao", operator: "eq", value: "DUE_THIS_MONTH" }],
  });
  assert.ok(request);
  const result = projectFacts(request, []);
  assert.ok(result.status === "ok");
  assert.deepEqual(result.analysis?.cuts, ["A vencer neste mês, sem vencidas"]);
});
void it("honors a named school semester even if the plan omits its period", async () => {
  const query = { measures: ["parcela.previsto"], groupBy: [] };
  assert.deepEqual(
    await alignQuestion(query, { ...context, question: "Receita no semestre 2026.2" }),
    { ...query, period: await calendar() },
  );
});
