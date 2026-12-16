import { conversar, shutdown } from "./index.js";
import { spent } from "./cost.js";
import { readFileSync } from "node:fs";
try {
  const file = process.argv[2];
  const text = readFileSync(file, "utf8").trim();
  const list: string[][] = file.endsWith(".jsonl")
    ? text.split("\n").map((line) => JSON.parse(line))
    : [file.endsWith(".json") ? JSON.parse(text) : text.split("\n")];
  const engine = process.argv.includes("--steps")
    ? "steps"
    : process.argv.includes("--sql")
      ? "sql"
      : "ladder";
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(12, list.length) }, async () => {
      while (next < list.length) {
        const id = next++;
        await conversar(list[id], {
          engine,
          groupMemory: process.argv.includes("--group-memory"),
          onTurn: (t) => console.log(JSON.stringify({ conversation: id, ...t })),
        });
      }
    }),
  );
} catch {
  console.error("Não foi possível executar.");
  process.exitCode = 1;
} finally {
  console.log(spent());
  await shutdown().catch(() => {});
}
