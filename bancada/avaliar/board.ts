import { appendFileSync, readFileSync } from "node:fs";
import type { Turn } from "../chat/contract.js";
const placar = "bancada/PLACAR.md";
function header() {
  const history = readFileSync(placar, "utf8");
  if (history.includes("## Astra · régua atual")) return;
  appendFileSync(
    placar,
    `
## Astra · régua atual

As linhas acima usam a régua anterior. Abaixo, cada resposta certa vale 1 e uma útil incompleta vale 0,5. Variação de até três pontos não demonstra melhora. Falsos contam turnos com número falso afirmado com confiança. Esquemas contam pedidos explícitos de descrição. Erros contam falhas de chamadas, sem contar descrições devolvidas como mensagens. Tempos de resposta somente na amostra serial C8, F1 e S1. Releituras preservam as respostas originais.

| Rodada UTC | Mudança | Motor e etapa | Pontos | Falsos | Esquemas | Erros | Regressões | Mediana s | Pior s | US$/pergunta | Chamadas/pergunta | Tokens por nível | Etapas |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- | --- |
`,
  );
}
export function withoutModel(turns: Turn[]) {
  return turns.filter(
    (t) => !t.timings?.length && !t.inputTokens && !t.calls.length && t.cost === 0,
  ).length;
}
export function callStats(turns: Turn[]) {
  let schemas = 0,
    errors = 0;
  for (const c of turns.flatMap((t) => t.calls ?? [])) {
    const schema = (c.input as { esquema?: boolean } | null)?.esquema === true;
    if (schema) schemas++;
    if (
      c.error &&
      (!schema || /desconhecido|indisponível|acesso negado|não existe|não autorizad/i.test(c.error))
    )
      errors++;
  }
  return [String(schemas), String(errors)];
}
export function board(
  tape: Record<string, Turn[]>,
  scores: any,
  prev: any,
  engine: string,
  stage: string,
  label: string,
  save: boolean,
  replayTime?: string,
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
  const when = replayTime ?? new Date().toISOString().slice(11, 19);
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
  const skipped = engine === "prod" ? "n/d" : withoutModel(Object.values(tape).flat());
  console.log("Sem modelo", skipped);
  if (!save) return;
  header();
  const ref =
    engine + " " + stage + (Object.keys(tape).length > 1 ? " (paralelo)" : " (individual)");
  appendFileSync(
    "bancada/PLACAR.md",
    "| " +
      [
        when,
        change,
        ref + " · sem modelo " + skipped,
        result,
        String(rows.filter((g) => g.wrongNumber).length),
        ...callStats(Object.values(tape).flat()),
        broken.join(", ") || "—",
        "—",
        "—",
        (cost / n).toFixed(6),
        (calls / n).toFixed(2),
        levels,
        steps.join(" · "),
      ].join(" | ") +
      " |\n",
  );
  if (replayTime) return;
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

// Only the serial timing script calls this, while holding the bench lock.
export function serialBoard(tape: Record<string, Turn[]>, engine: string, label: string) {
  if (
    Object.keys(tape).sort().join(",") !== "C8,F1,S1" ||
    tape.C8?.length !== 8 ||
    tape.F1?.length !== 9 ||
    tape.S1?.length !== 9
  )
    throw Error("Amostra serial incompleta");
  const turns = Object.values(tape).flat();
  const times = turns.map((t) => t.ms / 1000).sort((a, b) => a - b);
  if (times.some((n) => !Number.isFinite(n) || n <= 0)) throw Error("Tempo inválido");
  header();
  const fields = [
    new Date().toISOString().slice(11, 19),
    label,
    engine + " serial C8 F1 S1 · sem modelo " + withoutModel(turns),
    "—",
    "—",
    ...callStats(turns),
    "—",
    ((times[12]! + times[13]!) / 2).toFixed(2),
    times[25]!.toFixed(2),
    (turns.reduce((s, t) => s + t.cost, 0) / 26).toFixed(6),
    (turns.reduce((s, t) => s + t.calls.length, 0) / 26).toFixed(2),
    "—",
    "—",
  ];
  appendFileSync(
    "bancada/PLACAR.md",
    "| " + fields.map((s) => s.replace(/[|\r\n]/g, " ")).join(" | ") + " |\n",
  );
}
