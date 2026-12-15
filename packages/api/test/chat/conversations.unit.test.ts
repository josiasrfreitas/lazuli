import { test } from "node:test";
import { strictEqual } from "node:assert";
import { grade, type Reading, type Failure } from "./eval/conversations/grade.js";
const truth = { subject: "turmas", shape: "lista", rows: [{ turma: "E1" }] };
const ok: Reading = {
  subject: "turmas",
  shape: "lista",
  restriction: "applied",
  period: true,
  cut: true,
  thread: true,
  rows: [{ turma: "E1" }],
};
for (const [question, answer] of [
  [
    "quais sao as turmas da terça?",
    "Alunos ativos por horário e turma, tabelas a partir de QUA-09:00, sem terça",
  ],
  ["somente da terça", "Alunos ativos de todos os horários, barras, Sem filtro de período"],
]) {
  test(question + " → " + answer, () => {
    // Hand coding of the visible answer. Neither mentions the unfulfilled weekday.
    strictEqual(
      grade(truth, {
        ...ok,
        subject: "ativos",
        shape: question?.startsWith("somente") ? "grafico" : "tabela",
        rows: [],
        restriction: "silent",
      }),
      "silently ignored",
    );
  });
}
const broken: [Failure, Partial<Reading>][] = [
  ["wrong question", { subject: "ativos" }],
  ["wrong period", { period: false }],
  ["wrong cut", { cut: false }],
  ["wrong shape", { shape: "numero" }],
  ["lost thread", { thread: false }],
  ["wrong values", { rows: [...ok.rows, ...ok.rows] }],
  ["unavailable", { restriction: "disclosed" }],
];
for (const [failure, change] of broken)
  test(failure, () => strictEqual(grade(truth, { ...ok, ...change }), failure));
test("refusal needs a reason", () =>
  strictEqual(grade({ ...truth, shape: "recusa" }, { ...ok, shape: "recusa" }), "wrong reason"));
test("accept equivalent table", () => strictEqual(grade(truth, { ...ok, shape: "tabela" }), null));
test("missing assessment", () => strictEqual(grade(truth), "unreviewed"));
