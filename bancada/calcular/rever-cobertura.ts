// Offline counterfactual, restricted to the released development benchmarks.
import { readFileSync, readdirSync } from "node:fs";
import { coverage, OutOfScope, source } from "./cobertura.js";
import type { Turn, Result } from "../chat/contract.js";
const dir = "/mnt/data/lazuli-365/rodadas/";
const read = (file: string) => JSON.parse(readFileSync(dir + file, "utf8"));
const stats = {
  tapes: 0,
  affectedTapes: 0,
  turns: 0,
  calls: 0,
  unavailable: 0,
  rejectedCalls: 0,
  rejectedTurns: 0,
  wrong: 0,
  partial: 0,
  correct: 0,
  falseNumber: 0,
  previouslySuccessfulCalls: 0,
  successfulTurns: 0,
  successfulWrong: 0,
};
for (const file of readdirSync(dir).filter((f) =>
  /^ladder-(rapida|relampago)-\d+\.astra\.notas\.json$/.test(f),
)) {
  const tape: Record<string, Turn[]> = read(file.replace(".astra.notas", ""));
  const notes = read(file);
  stats.tapes++;
  let affected = false;
  for (const [id, turns] of Object.entries(tape)) {
    const results = new Map<string, Result>();
    for (const [i, turn] of turns.entries()) {
      const grade = notes[id]?.[i];
      if (!grade) continue;
      stats.turns++;
      let triggered = false,
        successful = false;
      for (const call of turn.calls) {
        const input = call.input as Record<string, any>;
        const result = call.result;
        const r: Result = {
          name: input.nome ?? input.key ?? call.tool,
          filters: result?.filters ?? input.filtros ?? {},
          cut: false,
          columns: result?.columns ?? [],
          rows: [],
          total: 0,
        };
        if (call.tool === "calcular") {
          stats.calls++;
          if (
            !Array.isArray(input.ids) ||
            !input.ids.length ||
            !input.ids.every((id: string) => results.has(id))
          ) {
            stats.unavailable++;
            continue;
          }
          const tables = input.ids.map((id: string) => ({
            ...results.get(id)!,
            name: id,
            coverage: source(results.get(id)!, id),
          }));
          try {
            r.coverage = coverage(
              input,
              tables,
              input.motor ?? (input.sql ? "sql" : "steps"),
              result && result.total <= result.rows.length ? result.rows : undefined,
            );
          } catch (err) {
            if (!(err instanceof OutOfScope)) throw err;
            stats.rejectedCalls++;
            if (call.id && !call.error) {
              stats.previouslySuccessfulCalls++;
              if (!successful) {
                stats.successfulTurns++;
                if (grade.points === 0) stats.successfulWrong++;
              }
              successful = true;
            }
            if (!triggered) {
              stats.rejectedTurns++;
              if (grade.points === 1) stats.correct++;
              else if (grade.points === 0.5) stats.partial++;
              else stats.wrong++;
              if (grade.wrongNumber) stats.falseNumber++;
              console.log(
                file.split("-")[2]!.split(".")[0],
                id + "." + (i + 1),
                grade.kind,
                err.message.slice(0, 120),
              );
            }
            affected = triggered = true;
            r.coverage = tables.flatMap((t: Result) => t.coverage ?? []);
          }
        }
        if (call.id) results.set(call.id, r);
      }
    }
  }
  if (affected) stats.affectedTapes++;
}
console.log(stats);
