import assert from "node:assert/strict";
import { it } from "node:test";
import { chartRows } from "../../src/features/chat-elements/dataset-answer.js";

void it("pivots status into series without filling missing month values", () => {
  assert.deepEqual(
    chartRows(
      [
        { mes: "2020-01", situacao: "Paga", saldo: 0 },
        { mes: "2020-01", situacao: "Vencida", saldo: 100 },
        { mes: "2020-03", situacao: "Vencida", saldo: 50 },
      ],
      {
        categories: ["2020-01", "2020-03"],
        groups: ["Paga", "Vencida"],
        axis: "mes",
        series: "situacao",
        measure: "saldo",
      },
    ),
    [
      { category: "2020-01", v0: 0, v1: 100 },
      { category: "2020-03", v1: 50 },
    ],
  );
});
