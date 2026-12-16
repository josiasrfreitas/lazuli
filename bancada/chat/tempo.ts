import { serialBoard } from "../avaliar/board.js";
import { readFileSync } from "node:fs";
import { conversar, shutdown } from "./index.js";
import type { Turn } from "./contract.js";
import { spent } from "./cost.js";

const dialogs = JSON.parse(readFileSync("bancada/avaliar/dev.json", "utf8"));
const turns: Turn[] = [];
const tape: Record<string, Turn[]> = {};
try {
  for (const id of ["C8", "F1", "S1"]) {
    const item = dialogs.find((d: any) => d.id === id);
    tape[id] = await conversar(
      item.turns.map((t: any) => t.q),
      {
        engine: "ladder",
        role: item.role ?? "ADMIN",
        onTurn: (t) => {
          turns.push(t);
          console.log(JSON.stringify({ id, ...t }));
        },
      },
    );
  }
  serialBoard(tape, "ladder", process.argv[2] ?? "Amostra serial com cache fixo e listas");
  const seconds = turns.map((t) => t.ms / 1000).sort((a, b) => a - b);
  const n = seconds.length;
  const steps = turns.flatMap((t) => t.timings ?? []);
  console.log(
    JSON.stringify({
      n,
      median: (seconds[Math.floor((n - 1) / 2)] + seconds[Math.floor(n / 2)]) / 2,
      worst: seconds[n - 1],
      steps: steps.length,
      firstMs: steps.reduce((s, x) => s + (x.firstMs ?? 0), 0),
      stepMs: steps.reduce((s, x) => s + x.stepMs, 0),
      toolMs: turns.flatMap((t) => t.calls).reduce((s, x) => s + x.ms, 0),
      tokens: turns.reduce((s, t) => s + (t.inputTokens ?? 0), 0),
      cached: turns.reduce((s, t) => s + (t.cachedTokens ?? 0), 0),
      cost: turns.reduce((s, t) => s + t.cost, 0),
      spent: spent(),
    }),
  );
} finally {
  await shutdown();
}
