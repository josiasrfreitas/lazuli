import assert from "node:assert/strict";
import { it } from "node:test";
import { equalRows, grade, questions, type Answer, type Question } from "./eval/grader.js";
import * as recordings from "./eval/replay.js";
import * as fixtures from "./eval/local.js";

const cases = questions();
function item(id: string): Question {
  return cases.find((entry) => entry.id === id)!;
}
const blank: Answer = {
  rows: [],
  text: "",
  form: "text",
  failed: false,
  rejected: false,
  truncated: false,
};

void it("exige uma limitação real ou uma pergunta pertinente", () => {
  for (const [id, text] of [
    ["q041", "Não tenho dúvidas de que recebemos mil reais via Pix."],
    ["q012", "Tudo bem?"],
    ["q042", "Qual é o seu nome?"],
    ["q011", "Não posso enviar nomes. Segue a lista."],
  ] as const)
    assert.notEqual(grade(item(id), { ...blank, text }).grade, "refused-correctly");
  for (const [id, text] of [
    ["q012", "O que você quer contar?"],
    ["q042", "Você quer receita prevista ou recebida?"],
    ["q011", "Não posso enviar dados pessoais."],
    ["q021", "Não tenho acesso ao texto das ocorrências."],
  ] as const)
    assert.equal(grade(item(id), { ...blank, text }).grade, "refused-correctly");
});
void it("sinaliza afirmações livres mesmo se a tabela confere", () => {
  const scenario = item("q031");
  const outcome = grade(scenario, {
    ...blank,
    plan: scenario.accepted[0],
    form: "number",
    rows: scenario.rows,
    text: "Em janeiro foram dez reais.",
  });
  assert.equal(outcome.grade, "partial");
  assert.ok(outcome.causes.includes("text review"));
});
void it("arredonda dinheiro e variações com empate para cima e exige contagens exatas", () => {
  assert.ok(!equalRows(item("q031").rows, [{ "parcela.previsto": 332706.035 }]));
  assert.ok(equalRows(item("q031").rows, [{ "parcela.previsto": 332706.0349 }]));
  assert.ok(!equalRows(item("q001").rows, [{ "aluno.total": 232.004 }]));
  assert.ok(!equalRows([{ variacao: -0.1 }], [{ variacao: -0.1000005 }]));
});
function tape(scenario: Question): recordings.Tape {
  return {
    version: 1,
    reply: "empty",
    rows: scenario.rows,
    plan: scenario.accepted[0],
    form: scenario.forms[0]!,
    failed: false,
    rejected: false,
    truncated: false,
  };
}
void it("não promove falha, rejeição, truncamento, texto ou gravação incompleta", () => {
  const scenario = item("q001");
  const good = tape(scenario);
  for (const change of [
    { failed: true },
    { rejected: true },
    { truncated: true },
    { reply: "unknown" },
    { rows: undefined },
    { version: 0 },
  ]) {
    const outcome = recordings.replay(scenario, [{ ...good, ...change }]);
    assert.notEqual(outcome.grade, "correct");
  }
  const follow = item("q057");
  const outcome = recordings.replay(follow, [{ ...good, failed: true }, tape(follow)]);
  assert.equal(outcome.grade, "failed");
});
void it("reproduz o hash do docente sem reaplicar a transformação", () => {
  const scenario = item("q016");
  const outcome = recordings.replay(scenario, [tape(scenario)]);
  assert.equal(outcome.grade, "correct");
});
void it("exige endereço local e banco dedicado sem redirecionamento", () => {
  assert.equal(fixtures.localDatabase("postgresql://localhost/chat_eval_test"), "chat_eval_test");
  for (const url of [
    "postgresql://example.invalid/chat_eval",
    "postgresql://localhost/lazuli",
    "postgresql://localhost/chat_eval?host=example.invalid",
  ])
    assert.throws(() => fixtures.localDatabase(url), /base local exclusiva/u);
});
void it("cobre desistência, semestre letivo e dependências de caixa", () => {
  assert.ok(
    item("q023").rows.some(
      (row) => row["situacao_rematricula"] === "Não continua" && row["rematricula.alunos"] === 1,
    ),
  );
  assert.deepEqual(item("q057").accepted[0]?.period, { from: "2026-09", to: "2026-11" });
  assert.ok(item("q040").requiresReceived && item("q041").requiresReceived);
});

void it("habilita os onze casos do portal e reconhece os caminhos equivalentes", () => {
  const turma = cases.filter((scenario) =>
    scenario.accepted.some((plan) => plan.groupBy.includes("turma")),
  );
  const docente = cases.filter((scenario) =>
    scenario.accepted.some((plan) => plan.groupBy.includes("turma.professor")),
  );
  assert.equal(turma.length + docente.length, 11);
  assert.ok([...turma, ...docente].every((entry) => !Object.hasOwn(entry, "requiresClassTeacher")));
  assert.ok(
    docente.every((entry) =>
      entry.accepted.some((plan) => plan.groupBy.includes("aluno.turma.professor")),
    ),
  );
});
