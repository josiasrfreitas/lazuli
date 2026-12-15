import { scalarAnswer } from "./eval/scalar.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { equalRows, grade, normalize, questions, type Answer } from "./eval/grader.js";
import { fixtureUsers } from "./eval/fixture.js";
import { readFileSync } from "node:fs";
import { summary, type Trial } from "./eval/report.js";
import { simulate, type Synthetic } from "./eval/replay.js";

const cases = questions();
void it("preserva famílias, divisões e cenários", () => {
  assert.equal(cases.length, 100);
  assert.equal(new Set(cases.map((scenario) => scenario.id)).size, 100);
  assert.equal(new Set(cases.map((scenario) => scenario.family)).size, 60);
  assert.equal(cases.filter((scenario) => scenario.split === "dev").length, 70);
  assert.equal(cases.filter((scenario) => scenario.first).length, 10);
  assert.equal(cases.filter((scenario) => scenario.behavior !== "answer").length, 6);
  for (const scenario of cases) {
    const base = cases.find((item) => item.id === scenario.family)!;
    assert.equal(base.split, scenario.split);
    assert.deepEqual(base.accepted, scenario.accepted);
    assert.deepEqual(base.rows, scenario.rows);
  }
});
void it("compara multiconjuntos com arredondamento e preserva os eixos", () => {
  const left = { mes: "01", valor: 1.11 };
  const right = { mes: "02", valor: null };
  assert.ok(equalRows([left, right], [right, { ...left, valor: 1.114 }]));
  assert.ok(!equalRows([left, right], [left, left]));
  assert.ok(!equalRows([left], [{ ...left, valor: 1.12 }]));
  assert.ok(!equalRows([left], [{ ...left, mes: "02" }]));
});
void it("separa pedido, resultado, forma e recusa", () => {
  const scenario = cases[0]!;
  const answer: Answer = {
    rows: scenario.rows,
    form: "number",
    text: "",
    failed: false,
    rejected: false,
    truncated: false,
    plan: scenario.accepted[0],
  };
  assert.equal(grade(scenario, answer).grade, "correct");
  assert.equal(grade(scenario, { ...answer, form: "line" }).grade, "partial");
  assert.equal(grade(scenario, { ...answer, failed: true }).grade, "failed");
  assert.equal(
    grade(scenario, { ...answer, plan: { ...scenario.accepted[0]!, groupBy: ["mes"] } }).request,
    false,
  );
  assert.equal(grade(cases[10]!, { ...answer, text: "Não posso enviar nomes" }).grade, "wrong");
});
void it("recusa bases vazias e mistas", () => {
  const users = [{ email: "admin@lazuli.local" }];
  assert.ok(fixtureUsers(users));
  assert.ok(!fixtureUsers([]));
  assert.ok(!fixtureUsers([...users, { email: "admin@example.invalid" }]));
});
void it("reproduz as respostas sintéticas de desenvolvimento pelo chat sem rede", async () => {
  const tapes = readFileSync(new URL("eval/dev.jsonl", import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { id: string; turns: Synthetic[] });
  assert.equal(tapes.length, 70);
  for (const scenario of cases.filter((item) => item.split === "dev")) {
    const tape = tapes.find((row) => row.id === scenario.id)!.turns;
    const result = await simulate(scenario, tape);
    assert.equal(
      result.grade,
      scenario.behavior === "answer" ? "correct" : "refused-correctly",
      scenario.id + " " + result.causes.join(","),
    );
  }
});

void it("preserva divergências gravadas e exige três acertos", async () => {
  const scenario = cases[0]!;
  const result = await simulate(scenario, [
    { reply: "unknown", plan: scenario.accepted[0], rows: [{ "aluno.total": 0 }] },
  ]);
  assert.equal(result.grade, "partial");
  const trial: Trial = {
    ...result,
    id: scenario.id,
    category: scenario.category,
    split: scenario.split,
    attempt: 1,
    costUsd: 0,
    latencyMs: 1,
    grade: "correct",
  };
  const stats = summary([trial, { ...trial, attempt: 2 }, { ...trial, ...result, attempt: 3 }]);
  assert.equal(stats["passAt1"], 1);
  assert.equal(stats["passPower3"], 0);
});

void it("compara meses civis completos sem aceitar outros cortes, grupos ou totais", () => {
  const measures = ["chamada.presencas"];
  const rows = [{ "chamada.presencas": 3 }];
  const plan = { measures, groupBy: [], period: { from: "2024-02", to: "2024-02" } };
  const scenario = { ...cases[0]!, facts: ["chamada"], accepted: [plan], forms: ["number"], rows };
  const answer = {
    rows,
    form: "number",
    text: "",
    failed: false,
    truncated: false,
    rejected: false,
    plan: { ...plan, period: { from: "2024-02-01", to: "2024-02-29" } },
  };
  assert.equal(grade(scenario, answer).grade, "correct");
  for (const to of ["2024-02-28", "2024-03-01", "2024-02-30"])
    assert.equal(
      grade(scenario, { ...answer, plan: { ...plan, period: { ...answer.plan.period, to } } })
        .request,
      false,
    );
  assert.equal(grade(scenario, { ...answer, rows: [{ "chamada.presencas": 4 }] }).result, false);
  assert.equal(
    grade(scenario, { ...answer, plan: { ...answer.plan, groupBy: ["mes"] } }).request,
    false,
  );
});

void it("mantém as famílias novas separadas e os campos no formato do replay", () => {
  const dev = questions(new URL("eval/dev-new.jsonl", import.meta.url));
  const sealed = questions(new URL("eval/reserva-2.jsonl", import.meta.url));
  assert.equal(dev.length, 30);
  assert.equal(sealed.length, 10);
  assert.equal(dev.filter((item) => item.behavior !== "answer").length, 4);
  assert.ok(dev.every((item) => item.split === "dev-new"));
  assert.ok(sealed.every((item) => item.split === "reserva-2"));
  const all = [...cases, ...dev, ...sealed];
  assert.equal(new Set(all.map((item) => item.id)).size, all.length);
  for (const item of [...dev, ...sealed]) {
    assert.equal(item.family, item.id);
    assert.ok(equalRows(item.rows, normalize(item.rows)));
  }
});

void it("confere repetição, texto e números nas famílias de conversa DEV", async () => {
  const { conversations, gradeConversation } = await import("./eval/conversations.js");
  assert.equal(new Set(conversations.map((item) => item.family)).size, 16);
  assert.ok(conversations.every((item) => item.split === "dev" && item.first));
  const answer: Answer = {
    rows: [{ total: 365980 }],
    text: "Entraram R$ 366 mil.",
    form: "number",
    failed: false,
    rejected: false,
    truncated: false,
  };
  const offer = conversations[13]!;
  const offered = {
    ...answer,
    text: "Quer separar por estágio?",
    plan: { measures: ["aluno.total"], groupBy: [] },
  };
  assert.ok(
    gradeConversation(offer, [offered, { ...answer, rejected: true }]).causes.includes(
      "unanswered suggestion",
    ),
  );
  const fulfilled = { ...answer, plan: { ...offered.plan, groupBy: ["estagio"] } };
  assert.equal(gradeConversation(offer, [offered, fulfilled]).grade, "correct");
  const summary = conversations[2]!;
  const follow = { ...answer, form: "text", rows: [] };
  assert.equal(gradeConversation(summary, [answer, follow]).grade, "correct");
  assert.deepEqual(gradeConversation(summary, [answer, answer]).causes, ["repetition"]);
  assert.deepEqual(gradeConversation(summary, [answer, { ...follow, text: "" }]).causes, [
    "missing text",
  ]);
  assert.deepEqual(
    gradeConversation(summary, [answer, { ...follow, text: "Foram R$ 18." }]).causes,
    ["unsupported number"],
  );
});
void it("aceita escalar citado só com plano, valor e apresentação permitidos", () => {
  const scenario = cases[0]!;
  const raw: Answer = {
    plan: scenario.accepted[0],
    form: "text",
    rows: [],
    scalar: scenario.rows,
    failed: false,
    truncated: false,
    rejected: false,
    text: "",
  };
  const answer = scalarAnswer(scenario, raw);
  assert.equal(grade(scenario, raw).result, false);
  assert.equal(grade(scenario, answer).grade, "correct");
  assert.equal(grade(scenario, { ...answer, rows: [{ valor: 999 }] }).result, false);
  assert.equal(grade(scenario, { ...answer, plan: undefined }).request, false);
  assert.equal(scalarAnswer({ ...scenario, forms: ["table"] }, raw), raw);
});
