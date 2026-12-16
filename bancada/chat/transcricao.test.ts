import { test } from "node:test";
import assert from "node:assert/strict";
import { transcricao } from "./transcricao.js";
import type { Results } from "./contract.js";
test("sinaliza turma e horário copiados de linhas diferentes", () => {
  const rows = [
    { hora: "14:00", turma: "TURMA_001" },
    { hora: "19:00", turma: "TURMA_002" },
  ];
  const results: Results = new Map([
    ["r1", { name: "horarios", total: 2, rows, filters: {}, columns: [], cut: false }],
  ]);
  assert.deepEqual(
    transcricao("| Hora | Turma |\n| 14h | TURMA_001 |\n| 19:00 | TURMA_001 |", results),
    { checked: 2, misses: [3] },
  );
});
