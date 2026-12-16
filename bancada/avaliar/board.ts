import { appendFileSync } from "node:fs";
import type { Turn } from "../chat/contract.js";
export function board(
  tape: Record<string, Turn[]>,
  scores: any,
  prev: any,
  engine: string,
  stage: string,
  label: string,
  save: boolean,
) {
  const rows = Object.entries(scores).flatMap(([id, grades]: any) =>
    grades.map((g: any, i: number) => ({
      ...g,
      key: id + "." + (i + 1),
      was: prev[id]?.[i]?.kind,
      turn: tape[id]?.[i],
    })),
  );
  const n = rows.length,
    correct = rows.reduce((total, g) => total + g.points, 0);
  const broken = rows.filter((g) => g.was === "certa" && g.kind !== "certa").map((g) => g.key);
  const fixed = rows
    .filter((g) => g.was && g.was !== "certa" && g.kind === "certa")
    .map((g) => g.key);
  const times = rows.flatMap((g) => (g.turn ? [g.turn.ms / 1000] : [])).sort((a, b) => a - b);
  const median =
    ((times[Math.floor((times.length - 1) / 2)] ?? 0) +
      (times[Math.floor(times.length / 2)] ?? 0)) /
    2;
  const worst = times.at(-1) ?? 0;
  const cost = rows.reduce((s, r) => s + (r.turn?.cost ?? 0), 0);
  const calls = rows.reduce((s, r) => s + (r.turn?.calls?.length ?? 0), 0);
  const tokens = new Map<string, number>();
  for (const r of rows)
    for (const [key, v] of Object.entries(r.turn?.promptTokens ?? {}))
      tokens.set(key, (tokens.get(key) ?? 0) + Number(v));
  const levels = [...tokens].map(([k, v]) => k + " " + Math.round(v / n)).join(", ") || "—";
  const steps = [];
  for (const name of ["indicadores", "consultar", "calcular"]) {
    const used = rows.filter((r) => r.turn?.calls?.some((c) => c.tool === name));
    const ms = used.reduce(
      (s, r) => s + r.turn.calls.filter((c) => c.tool === name).reduce((a, c) => a + c.ms, 0),
      0,
    );
    const ended = used
      .filter((r) => r.turn.calls.at(-1)?.tool === name && r.kind !== "certa")
      .map((r) => r.key);
    const desc =
      name +
      " " +
      used.filter((g) => g.kind === "certa").length +
      "/" +
      used.length +
      " em " +
      (ms / 1000).toFixed(2) +
      "s";
    console.log(desc, ended.length ? "última etapa nas falhas " + ended.join(", ") : "");
    steps.push(desc);
  }
  const when = new Date().toISOString().slice(11, 19);
  const change = label.replace(/[|\r\n]/g, " ").slice(0, 100);
  const result = correct + "/" + n;
  console.log(
    "Mediana",
    median.toFixed(2),
    "pior",
    worst.toFixed(2),
    "US$",
    cost.toFixed(6),
    "chamadas",
    calls,
  );
  if (!save) return;
  const ref = engine + " " + stage;
  appendFileSync(
    "bancada/PLACAR.md",
    "| " +
      [
        when,
        change,
        ref,
        result,
        broken.join(", ") || "—",
        median.toFixed(2),
        worst.toFixed(2),
        (cost / n).toFixed(6),
        (calls / n).toFixed(2),
        levels,
        steps.join(" · "),
      ].join(" | ") +
      " |\n",
  );
  appendFileSync(
    "bancada/MUDANCAS.md",
    "\n- " +
      when +
      " UTC · " +
      ref +
      " · " +
      change +
      " · " +
      result +
      ". Corrigidas " +
      (fixed.join(", ") || "nenhuma") +
      ". Regressões " +
      (broken.join(", ") || "nenhuma") +
      ".\n",
  );
}
