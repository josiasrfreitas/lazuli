import { additiveColumns } from "./calculation/units.js";
import type { PieceProblem } from "./chart.js";
import type { Result } from "./result.js";

/*
 * The one rule for whatever speaks of a whole: totals, "Outros", percentages, rings, pies and full
 * bars. A column adds up when its lineage says so, and only over a result that was not cut short.
 */

const alternative = " Compare os valores em barras com bar e labels=value.";
export const partialResult =
  "este resultado é só um recorte de uma lista maior. Use o resultado completo, com top para resumir, ou calcule de novo sem limite.";

/** Whether rows were left out by a limit, so that nothing here says what the whole is. */
export function cutShort({ cut, total, rows, limited }: Result): boolean {
  return cut || limited === true || total !== rows.length;
}

/** Why the column cannot be added up, or undefined when it can. Without proof, it cannot. */
export function sumProblem(result: Result, name: string): PieceProblem | undefined {
  if (result.vouched) return;
  if (cutShort(result)) return { code: "piece_partial_result", text: partialResult + alternative };
  if (additiveColumns(result).includes(name)) return;
  return {
    code: "piece_not_additive",
    text:
      name +
      " não tem soma comprovada. Só medidas aditivas formam um total: use sum ou count em group, sem médias, percentuais ou contagens distintas que se repetem." +
      alternative,
  };
}
