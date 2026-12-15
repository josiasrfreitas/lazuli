import type { grade, Question } from "./grader.js";
export type Trial = ReturnType<typeof grade> &
  Pick<Question, "id" | "category" | "split"> & {
    attempt: number;
    costUsd: number;
    latencyMs: number;
  };
const passed = (trial: Trial): boolean => ["correct", "refused-correctly"].includes(trial.grade);
function rate<T>(rows: T[], test: (row: T) => boolean): number | null {
  return rows.length > 0 ? rows.filter((item) => test(item)).length / rows.length : null;
}
type Summary = Record<string, number | null | undefined | Record<string, number>>;
export function summary(trials: Trial[]): Summary {
  const times = trials.map((trial) => trial.latencyMs).toSorted((left, right) => left - right);
  const groups = [...new Set(trials.map((trial) => trial.id))].map((id) =>
    trials.filter((trial) => trial.id === id),
  );
  const complete = groups.filter((group) => group.length === 3);
  const counts = new Map<string, number>();
  for (const trial of trials)
    for (const cause of trial.causes) counts.set(cause, (counts.get(cause) ?? 0) + 1);
  const answers = trials.filter((trial) => trial.request !== null);
  return {
    questions: groups.length,
    attempts: trials.length,
    complete: complete.length,
    passAt1: rate(
      trials.filter((trial) => trial.attempt === 1),
      passed,
    ),
    passPower3: rate(complete, (group) => group.every((item) => passed(item))),
    request: rate(answers, (trial) => !!trial.request),
    result: rate(answers, (trial) => !!trial.result),
    presentation: rate(answers, (trial) => !!trial.presentation),
    refusalStructure: rate(
      trials.filter((trial) => trial.structure !== undefined),
      (trial) => !!trial.structure,
    ),
    judgeAttempts: trials.filter((trial) => typeof trial.judgeMatch === "boolean").length,
    judgeAccuracy: rate(
      trials.filter((trial) => typeof trial.judgeMatch === "boolean"),
      (trial) => !!trial.judgeMatch,
    ),
    refusalsCorrect: trials.filter((trial) => trial.grade === "refused-correctly").length,
    refusals: trials.length - answers.length,
    causes: Object.fromEntries(counts),
    costUsd: trials.reduce((sum, trial) => sum + trial.costUsd, 0),
    p50: times[Math.ceil(times.length * 0.5) - 1],
    p95: times[Math.ceil(times.length * 0.95) - 1],
  };
}
export function report(trials: Trial[]): object {
  return Object.fromEntries(
    ["dev", "dev-new", "held-out", "reserva-2", "staff"].map((split) => {
      const rows = trials.filter((trial) => trial.split === split);
      return [
        split,
        {
          ...summary(rows),
          categories: Object.fromEntries(
            [...new Set(rows.map((trial) => trial.category))].map((category) => [
              category,
              summary(rows.filter((trial) => trial.category === category)),
            ]),
          ),
        },
      ];
    }),
  );
}
