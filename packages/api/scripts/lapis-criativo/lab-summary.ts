import type { Usage } from "../../src/assistant/meter.js";
import type { Answered } from "./lab-loop.js";
import type { Score, Seen } from "./lab-score.js";

/** One answer of a round, as it is written down. */
export type Spent = Usage & { costUsd: number };
export type Row = Pick<Answered, "raw" | "problems" | "repaired" | "trace"> &
  Seen & {
    /** The level, and `+motivo` when the model read why a calculation failed. */
    level: string;
    /** Which repetition. */
    round: number;
    talk: string;
    question: string;
    ok: boolean;
    shapes: string[];
    right: Score | null;
    ms: number;
    steps: Spent[];
    costUsd: number;
    error?: string;
  };

const SECOND = 1000;
/** An answer that says it could not, or that came with nothing. */
const gaveUp = /não (?:consegui|foi possível|consigo)/iu;

const sum = (rows: readonly Row[], of: (row: Row) => number): number =>
  rows.reduce((total, row) => total + of(row), 0);
const share = (some: number, all: number): string => `${String(some)}/${String(all)}`;
const whole = ({ right }: Row): boolean => right !== null && right.right === right.of;

function lineOf(level: string, mine: readonly Row[]): object {
  const tokens = (of: (step: Spent) => number): number =>
    Math.round(
      sum(mine, (row) => row.steps.reduce((all, step) => all + of(step), 0)) / mine.length,
    );
  const checked = mine.filter(({ right }) => right !== null);
  const failed = mine.flatMap(({ trace = [] }) => trace.filter(({ id }) => !id));
  return {
    nivel: level,
    respondeu: share(mine.filter(({ ok }) => ok).length, mine.length),
    certas: share(
      checked.filter((row) => whole(row) && row.right?.accepted).length,
      checked.length,
    ),
    outra_leitura: checked.filter((row) => whole(row) && !row.right?.accepted).length,
    desistiu: mine.filter(({ ok, raw }) => !ok || gaveUp.test(raw)).length,
    chamadas_que_falharam: failed.length,
    recusas: sum(mine, ({ problems }) => problems.length),
    segundos: Number((sum(mine, ({ ms }) => ms) / mine.length / SECOND).toFixed(1)),
    entrada: tokens((step) => step.inputTokens - step.cachedInputTokens),
    em_cache: tokens((step) => step.cachedInputTokens),
    saida: tokens((step) => step.outputTokens),
    custo_usd: Number(sum(mine, ({ costUsd }) => costUsd).toFixed(4)),
  };
}

/** One line for each level; then, for each question, how many repetitions got it right. */
export function printSummary(rows: readonly Row[]): void {
  const levels = [...new Set(rows.map(({ level }) => level))];
  console.table(
    levels.map((level) =>
      lineOf(
        level,
        rows.filter((row) => row.level === level),
      ),
    ),
  );
  const questions = [...new Set(rows.map(({ question }) => question))];
  console.table(
    questions.map((question) => ({
      pergunta: question.slice(0, 56),
      ...Object.fromEntries(
        levels.map((level) => {
          const mine = rows.filter((row) => row.level === level && row.question === question);
          if (mine.every(({ right }) => right === null)) return [level, "ler"];
          const good = mine.filter((row) => whole(row) && row.right?.accepted).length;
          const other = mine.filter((row) => whole(row) && !row.right?.accepted).length;
          return [
            level,
            share(good, mine.length) + (other > 0 ? ` (+${String(other)} outra)` : ""),
          ];
        }),
      ),
    })),
  );
}
