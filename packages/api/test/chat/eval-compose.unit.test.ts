import assert from "node:assert/strict";
import { it } from "node:test";
import { readFileSync } from "node:fs";
import { grade, questions, type Answer } from "./eval/grader.js";

const cases = questions(new URL("./eval/dev-compose.jsonl", import.meta.url));
void it("separa quinze famílias de composição com SQL independente", () => {
  assert.equal(cases.length, 15);
  assert.equal(new Set(cases.map((item) => item.family)).size, 15);
  for (const item of cases) {
    assert.equal(item.split, "dev");
    assert.match(
      readFileSync(new URL("./eval/sql/" + item.id + ".sql", import.meta.url), "utf8"),
      /^select /iu,
    );
  }
});
void it("confere ordem das colunas, resultado SQL e ausência de releitura", () => {
  const scenario = {
    ...cases.find((item) => item.id === "q205")!,
    rows: [{ mes: "2026-01", saldo: 10, previsto: 30 }],
  };
  const call = {
    toolName: "compor",
    outcome: "ok" as const,
    dataClass: null,
    measures: [],
    filters: [],
    groupBy: [],
  };
  const response: Answer = {
    rows: [{ mes: "2026-01", "parcela.saldo": 10, "parcela.previsto": 30 }],
    audit: { calls: [call], codes: [] },
    text: "",
    form: "table",
    rejected: false,
    truncated: false,
    failed: false,
  };
  assert.equal(grade(scenario, response).grade, "correct");
  assert.equal(
    grade(scenario, { ...response, rows: [{ mes: "2026-01", previsto: 30, saldo: 10 }] }).result,
    false,
  );
  assert.equal(
    grade(scenario, {
      ...response,
      audit: { codes: [], calls: [call, { ...call, toolName: "recebiveis" }] },
    }).request,
    false,
  );
});
