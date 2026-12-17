import type { ShownColumn } from "../../src/assistant/presentation.js";
import type { Cell, Result, Row } from "../../src/assistant/result.js";
import type { VisibleSource } from "../../src/assistant/session.js";

/** A result as the person reads it: names in place of aliases, columns with their words. */
export type Shown = { columns: ShownColumn[]; rows: Row[]; total: number; totals?: Row };
export type Windows = Record<string, Shown>;

/** One tool call the bench already made, with what it gave back. */
export type Step = { tool: "consultar" | "calcular"; input: object; result: string };

/**
 * A question with its results already read. `results` is what the model sees, with aliases;
 * `windows` is what the person sees. The two meet only when a binding is resolved.
 */
export type Prepared = {
  id: string;
  question: string;
  /** The question as it goes to the model: no real name in it. */
  masked: string;
  steps: Step[];
  results: Record<string, Result>;
  windows: Windows;
};

export type Dataset = {
  preparedAt: string;
  actor: { role: string; semester: string };
  catalog: readonly VisibleSource[];
  questions: Prepared[];
};

/** Every alias the results hold, with the words it stands for. */
export function aliasesOf({
  results,
  windows,
}: Pick<Prepared, "results" | "windows">): Map<string, string> {
  const known = new Map<string, string>();
  for (const [id, result] of Object.entries(results))
    for (const [index, row] of result.rows.entries())
      for (const [name, value] of Object.entries(row)) {
        const shown = windows[id]?.rows[index]?.[name];
        if (typeof value === "string" && typeof shown === "string" && /^[A-Z]+_\d+$/u.test(value))
          known.set(value, shown);
      }
  return known;
}

export type { Cell, Result, Row, ShownColumn };
