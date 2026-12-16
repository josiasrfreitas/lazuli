// Run with --experimental-test-module-mocks against the bench fixture. No model calls.
import assert from "node:assert/strict";
import { mock } from "node:test";
import { readFileSync } from "node:fs";
import { assess } from "../avaliar/score.js";
import { SpendingLimit } from "./cost.js";

let n = 0;
const histories: string[] = [];
const withoutTools: number[] = [];
mock.module("../../packages/api/node_modules/ai/dist/index.js", {
  namedExports: {
    ...(await import("../../packages/api/node_modules/ai/dist/index.js")),
    tool: (spec: unknown) => spec,
    jsonSchema: (spec: unknown) => spec,
    streamText({ messages, tools, onStepEnd }: any) {
      histories.push(JSON.stringify(messages));
      n++;
      if (!tools) withoutTools.push(n);
      const text = [
        "Primeira resposta.",
        "",
        "GRUPO_999999",
        "ALUNO_999999",
        "Veja r12.",
        "Resposta corrigida.",
        "Fim.",
      ][n - 1];
      if (n === 8) throw new SpendingLimit();
      return {
        fullStream: (async function* () {
          if (n === 2) {
            onStepEnd({ usage: { inputTokenDetails: {}, outputTokenDetails: {} } });
            await tools.consultar.execute({ nome: "lista_aulas", filtros: { de: "2026-12-01" } });
            throw Error("DADO_PRIVADO");
          }
        })(),
        steps: [{ text, response: { messages: [{ role: "assistant", content: text }] } }],
      };
    },
  },
});
const { conversar, shutdown } = await import("./index.js");
try {
  const { gate } = await import("./gate.js");
  const g = await gate();
  const safe = await g.question("Alunos com sobrenome Costa");
  const marker = safe.match(/(?:BUSCA|GRUPO)_\d+/)?.[0];
  assert.ok(marker);
  await g.question("E as turmas?");
  assert.equal(g.unmask(marker), "Costa");
  const turns = await conversar([
    "Quantas aulas?",
    "E ontem?",
    "E amanhã?",
    "E hoje?",
    "E na semana?",
  ]);
  assert.deepEqual(
    turns.map((t) => !!t.executionFailed),
    [false, true, true, false, false],
  );
  assert.equal(turns[1]!.calls[0]?.id, "r1");
  assert.equal(turns[2]!.referenceIssue, "unknown-reference");
  assert.equal(turns[3]!.referenceIssue, "result-id");
  assert.deepEqual(withoutTools, [4, 6]);
  assert.match(histories[3]!, /referência GRUPO_999999/);
  assert.match(histories[5]!, /referência r12/);
  assert.equal(turns[3]!.answer, "Resposta corrigida.");
  assert.match(histories[6]!, /Resposta corrigida/);
  assert.doesNotMatch(histories[6]!, /r12|Reescreva/);
  assert.match(histories[4]!, /Primeira resposta/);
  assert.doesNotMatch(histories[4]!, /GRUPO_|ontem|amanhã|\br1\b/);
  const failed = turns.slice(1, 3);
  for (const t of failed) {
    assert.match(t.answer, /tentar de novo/);
    assert.doesNotMatch(t.answer, /GRUPO_|DADO_PRIVADO/);
  }
  const truths = failed.map((t) => ({
    q: t.question,
    subject: "aulas",
    sql: "",
    rows: [],
    forbid: [],
    gap: "sem leitura" as const,
  }));
  const scores = await assess({ id: "H1", goal: "", turns: truths }, truths, failed);
  assert.deepEqual(
    scores.map((s) => [s.kind, s.points]),
    [
      ["execução", 0],
      ["execução", 0],
    ],
  );
  const logs = readFileSync("/mnt/data/lazuli-365/chat-falhas.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((l) => l.pid === process.pid);
  assert.deepEqual(
    logs.map((l) => l.turn),
    [2, 3],
  );
  assert.match(logs[1].message, /Referência não traduzida/);
  assert.equal(logs[0].steps.length, 1);
  assert.equal(logs[0].tools[0].tool, "consultar");
  assert.ok(logs.every((l) => l.stack.length && l.ms >= 0));
  assert.doesNotMatch(
    JSON.stringify(logs),
    /DADO_PRIVADO|GRUPO_|lista_aulas|Primeira resposta|ontem/,
  );
  await assert.rejects(conversar(["E hoje?", "E amanhã?"]), SpendingLimit);
  assert.equal(n, 8);
  console.log("OK: interrupção, entrega, histórico, nota, diagnóstico e limite");
} finally {
  await shutdown();
}
