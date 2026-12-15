import { conversations, gradeConversation } from "../test/chat/eval/conversations.js";
import { reply, type Judgment } from "../test/chat/eval/refusal.js";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { judgeConversation, judgeText } from "../test/chat/eval/judge.js";
import { db } from "@lazuli/db";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import {
  chatModelPrice,
  chatCostUsd,
  isClaude,
  isChatModelId,
  type ChatModelId,
} from "../src/chat/models.js";
import { remainingReservation, stepEstimate } from "../src/chat/budget.js";
import { prismaChatStore } from "../src/chat/store.js";
import {
  refusalIssue,
  grade,
  positionalRows,
  questions,
  type Question,
  type Row,
  type Plan,
} from "../test/chat/eval/grader.js";
import { spending } from "../test/chat/eval/spending.js";
import { verify, verifyOrigin } from "../test/chat/eval/fixture.js";
import { conversation } from "../test/chat/eval/route.js";
import { report, type Trial } from "../test/chat/eval/report.js";
import { replay, version, type Tape } from "../test/chat/eval/replay.js";

const staffCount = 20,
  staffStart = 101,
  defaultCap = 5,
  repetitions = 3;
const options = process.argv.slice(2);
const newDev = questions(new URL("../test/chat/eval/dev-new.jsonl", import.meta.url));
const composing = options.includes("--dev-compose");
function selectedQuestions(): Question[] {
  if (composing) return questions(new URL("../test/chat/eval/dev-compose.jsonl", import.meta.url));
  if (options.includes("--dev-new")) return newDev;
  if (options.includes("--dev"))
    return [...questions().filter((item) => item.split === "dev"), ...newDev];
  return [
    ...questions(),
    ...newDev,
    ...questions(new URL("../test/chat/eval/reserva-2.jsonl", import.meta.url)),
  ];
}
const cases = selectedQuestions();
if (!composing && !options.includes("--dev-new")) cases.push(...conversations);
if (options.includes("--staff")) {
  const staff = questions(new URL("../test/chat/eval/staff.jsonl", import.meta.url));
  if (
    staff.length !== staffCount ||
    staff.some(
      (scenario, position) =>
        scenario.split !== "staff" || scenario.id !== "q" + String(staffStart + position),
    )
  )
    throw new Error("Conjunto da escola inválido");
  cases.push(...staff);
}
const allowed = new Set(
  cases.flatMap((scenario) =>
    scenario.accepted.flatMap((expected) => expected.filters?.map((filter) => filter.value) ?? []),
  ),
);
// Store only a closed vocabulary of catalog fields and fixture filter values.
function safePlan(plan?: Plan): Plan | undefined {
  if (!plan) return;
  const filters =
    plan.filters?.map((filter) => ({
      ...filter,
      value: allowed.has(filter.value) ? filter.value : "REDACTED",
    })) ?? [];
  const expressions = plan.expressions?.map(
    (expr) =>
      cases
        .flatMap((scenario) => scenario.accepted)
        .find((expected) => JSON.stringify(expected.expressions?.[0]) === JSON.stringify(expr))
        ?.expressions?.[0] ?? null,
  );
  return { ...plan, filters, ...(expressions ? { expressions } : {}) };
}
const labels = new Set(cases.flatMap((item) => item.rows.flatMap((row) => Object.values(row))));
const fields = new Set(cases.flatMap((item) => item.rows.flatMap((row) => Object.keys(row))));
function safeRows(rows: Row[]): Row[] {
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row)
        .map(([key, value]): [string, Row[string]] =>
          fields.has(key) ? [key, value] : ["_redacted", null],
        )
        .map(([key, value]) => [
          key,
          typeof value === "string" && !labels.has(value) ? "REDACTED" : value,
        ]),
    ),
  );
}
function modelFor(
  model: ChatModelId,
  send: typeof fetch,
): NonNullable<ReturnType<typeof createChatLanguageModel>> {
  const result = createChatLanguageModel(model, { shareTraffic: false, fetch: send });
  if (!result) throw new Error("Chave ausente");
  return result;
}
type SessionOptions = { model: ChatModelId; cap: number; file: string; trials: Trial[] };
type Session = {
  attempt: (item: Question, index: number) => Promise<boolean>;
  total: () => number;
};
type Turn = Awaited<ReturnType<ReturnType<typeof conversation>>>;
function invalidTurn(answer: Turn["answer"]): boolean {
  return answer.failed || answer.rejected || answer.truncated;
}
function gradeAttempt(
  scenario: Question,
  run: { turns: TurnLog[]; last: Turn["answer"] },
): ReturnType<typeof grade> {
  if (scenario.first && run.turns.length !== 2) return replay(scenario, run.turns);
  return grade(scenario, run.last);
}
type Sample = {
  turns: TurnLog[];
  answers: Turn["answer"][];
  last: Turn["answer"];
  responses: { text: string; evidence: string[] }[];
};
async function collect(
  prompts: string[],
  {
    ask,
    tracker,
  }: { ask: ReturnType<typeof conversation>; tracker: ReturnType<typeof accounting> },
): Promise<Sample> {
  const turns: TurnLog[] = [];
  const answers: Turn["answer"][] = [];
  const evidence: string[][] = [];

  for (const prompt of prompts) {
    const { answer, record } = await ask(prompt);

    answers.push(answer);
    evidence.push(
      record?.toolCalls.flatMap(({ input }) =>
        typeof input.evidence === "string" ? [input.evidence] : [],
      ) ?? [],
    );
    turns.push(tracker.recordTurn({ answer, record }));
    if (invalidTurn(answer)) break;
  }
  const last = answers.at(-1);
  if (!last) throw new Error("Resposta ausente");
  return {
    turns,
    answers,
    last,
    responses: answers.map((answer, index) => ({
      text: answer.text,
      evidence: evidence[index] ?? [],
    })),
  };
}
function recordComposition(
  scenario: Question,
  {
    turns,
    last,
    analysis,
  }: {
    turns: TurnLog[];
    last: Turn["answer"];
    analysis: Awaited<ReturnType<typeof judgeConversation>> | undefined;
  },
): { grounded?: boolean | null } {
  if (!composing) return {};
  const turn = turns.at(-1)!;
  turn.rows = safeRows(positionalRows(scenario, last.rows));
  turn.renamed = last.renamed;
  return { grounded: analysis?.verdict?.fundamentada ?? null };
}
function evaluation({ model, cap, file, trials }: SessionOptions): Session {
  const price = chatModelPrice(model)!;
  const store = prismaChatStore(db);

  const reserve = remainingReservation(price, 0);
  const judgeExtras = !composing && options.includes("--judge");

  const tracker = accounting(model, cap);
  tracker.createModel();
  async function reviewText(
    scenario: Question,
    { turns, last }: { turns: TurnLog[]; last: Turn["answer"] },
  ): Promise<number | null> {
    if (!last.text.trim() || invalidTurn(last) || (scenario.first && turns.length !== 2))
      return null;
    if (scenario.behavior === "answer" ? !judgeExtras : refusalIssue(last) !== null) return null;
    last.judge = await tracker.score(scenario, last);
    turns.at(-1)!.judge = last.judge;
    return last.judge.verdict?.score ?? null;
  }
  function reviewCost(scenario: Question): number {
    return scenario.behavior !== "answer" ||
      judgeExtras ||
      composing ||
      conversations.includes(scenario)
      ? stepEstimate(price)
      : 0;
  }
  async function attempt(scenario: Question, index: number): Promise<boolean> {
    const prompts = scenario.first ? [scenario.first, scenario.text] : [scenario.text];
    if (tracker.total() + reserve * prompts.length + reviewCost(scenario) > cap) return false;
    const ask = conversation({
      db,
      modelId: model,
      createModel: tracker.createModel,
      dataset: store.dataset!,
      readTool: store.readTool,
    });
    const start = performance.now();
    const previous = tracker.total();
    const { turns, answers, last, responses } = await collect(prompts, { ask, tracker });
    const latencyMs = performance.now() - start;
    const textScore = await reviewText(scenario, { turns, last });
    const analysis =
      composing || conversations.includes(scenario)
        ? await tracker.analyze(prompts, responses)
        : undefined;
    const grounding = recordComposition(scenario, { turns, last, analysis });
    const trial = {
      analysis,
      ...grounding,
      dataGrade:
        scenario.behavior === "answer" && !analysis
          ? gradeAttempt(scenario, { turns, last: { ...last, text: "" } }).grade
          : undefined,
      id: scenario.id,
      split: scenario.split,
      category: scenario.category,
      attempt: index,
      latencyMs,
      costUsd: tracker.total() - previous,
      ...(conversations.includes(scenario)
        ? gradeConversation(scenario, answers)
        : gradeAttempt(scenario, { turns, last })),
    };
    trials.push(trial);
    appendFileSync(file, JSON.stringify({ ...trial, model, turns, textScore }) + "\n");
    return true;
  }

  return { attempt, total: tracker.total };
}
type TurnLog = Tape & {
  form: string;
  latencyMs: number | undefined;
  costUsd: number;
  input: number | undefined;
  output: number | undefined;
  cached: number | null | undefined;
  droppedSentences: number | undefined;
  failed: boolean;
};
function accounting(
  model: ChatModelId,
  cap: number,
): {
  createModel: () => ReturnType<typeof modelFor>;
  total: () => number;
  recordTurn: (turn: Turn) => TurnLog;
  analyze: (
    questions: string[],
    responses: { text: string; evidence: string[] }[],
  ) => ReturnType<typeof judgeConversation>;
  score: (item: Question, last: Turn["answer"]) => Promise<Judgment>;
} {
  const price = chatModelPrice(model)!;
  const budget = spending({ cap, reserve: stepEstimate(price) });
  const dispatch = budget.guard(globalThis.fetch);
  const send: typeof fetch = async (input, init) => {
    await verifyOrigin(db);
    return dispatch(input, init);
  };
  const createModel = (): ReturnType<typeof modelFor> => modelFor(model, send);
  function charged({ answer, record }: Turn): number | null {
    return record && !answer.failed && !record.unknownSteps ? chatCostUsd(record, price) : null;
  }
  function recordTurn({ answer, record }: Turn): TurnLog {
    const usage = charged({ answer, record });
    const cost = budget.settle(usage, record?.modelRequests ?? 0);
    const plan = safePlan(answer.plan);

    return {
      plan,
      audit: answer.audit,
      visibleForecast: answer.visibleForecast,
      version,
      rejected: answer.rejected,
      truncated: answer.truncated,
      reply: reply(answer),
      form: answer.form,
      latencyMs: record?.durationMs,
      costUsd: cost,
      input: record?.inputTokens,
      output: record?.outputTokens,
      cached: record?.cachedInputTokens,
      rows: safeRows(answer.rows),
      droppedSentences: record?.droppedSentences,
      failed: answer.failed,
    };
  }
  async function score(scenario: Question, last: Turn["answer"]): Promise<Judgment> {
    return judgeText({
      model: createModel(),
      modelId: model,
      budget,
      question: scenario.text,
      text: last.text,
    });
  }

  return {
    total: budget.total,
    recordTurn,
    score,
    createModel,
    analyze: (prompts, responses) =>
      judgeConversation({
        model: createModel(),
        modelId: model,
        budget,
        question: JSON.stringify(prompts),
        text: JSON.stringify(responses),
      }),
  };
}
function spendingLimit(model: ChatModelId): number {
  const cap = Number(
    options.find((option) => option.startsWith("--usd="))?.slice("--usd=".length) ?? defaultCap,
  );
  if (!Number.isFinite(cap) || cap <= 0) throw new Error("Limite inválido");

  if (composing && (cap > defaultCap || model !== "gpt-6-luna"))
    throw new Error("Modelo ou limite inválido");
  return cap;
}
async function run(model: ChatModelId): Promise<void> {
  const cap = spendingLimit(model);
  const file = "chat-eval-" + Date.now() + ".jsonl";
  writeFileSync(file, "", { flag: "wx", mode: 0o600 });
  const trials: (Trial & { grounded?: boolean | null })[] = [];
  const session = evaluation({ model, cap, file, trials });
  let capped = false;
  const repeats = composing ? 2 : 1;
  outer: for (let round = 0; round < repeats; round++)
    for (let index = 1; index <= repetitions; index++)
      for (const scenario of cases) {
        if (!(await session.attempt(scenario, round * repetitions + index))) {
          capped = true;
          break outer;
        }
      }
  process.stdout.write(
    JSON.stringify({
      ...(composing
        ? {
            misleading: trials.filter((trial) => trial.grounded === false).length,
            unjudged: trials.filter((trial) => trial.grounded === null).length,
          }
        : {}),
      file,
      model,
      spent: session.total(),
      capped,
      skipped: 0,
      report: composing
        ? [0, 1].map((round) =>
            report(
              trials
                .filter((trial) => Math.floor((trial.attempt - 1) / repetitions) === round)
                .map((trial) => ({ ...trial, attempt: trial.attempt - round * repetitions })),
            ),
          )
        : report(trials),
    }) + "\n",
  );
}
function replayFile(provider: string, aggregate: boolean): void {
  const grades = [];
  for (const line of readFileSync(provider, "utf8").trim().split("\n")) {
    const recorded = JSON.parse(line) as { id: string; turns: Tape[]; grade: string };
    const scenario = cases.find(
      (item) => item.id === recorded.id && (aggregate || ["dev", "dev-new"].includes(item.split)),
    );
    if (scenario)
      grades.push({
        id: scenario.id,
        previous: recorded.grade,
        ...replay(scenario, recorded.turns),
      });
  }
  const output = aggregate
    ? {
        attempts: grades.length,
        differences: grades.filter((row) => row.grade !== row.previous).length,
      }
    : grades;
  process.stdout.write(JSON.stringify(output) + "\n");
  return;
}
async function verifyCompositions(): Promise<void> {
  await verify(db, cases);
  for (const row of cases.flatMap((item) => item.rows)) {
    for (const value of Object.values(row)) labels.add(value);
    for (const field of Object.keys(row)) fields.add(field);
  }
}
function liveModel({
  mode,
  provider,
  model,
}: {
  mode: string | undefined;
  provider: string | undefined;
  model: string | undefined;
}): ChatModelId {
  if (
    mode !== "live" ||
    !model ||
    !isChatModelId(model) ||
    provider !== (isClaude(model) ? "anthropic" : "openai")
  )
    throw new Error("Modelo inválido");
  return model;
}
async function main(): Promise<void> {
  const [mode, provider, model] = options;
  if (composing) await verifyCompositions();
  if ((mode === "replay" || mode === "replay-summary") && provider)
    return replayFile(provider, mode === "replay-summary");
  if (!composing)
    await verify(
      db,
      cases.filter((item) => !conversations.includes(item)),
    );
  if (mode === "verify") {
    process.stdout.write("SQL conferido.\n");
    return;
  }
  await run(liveModel({ mode, provider, model }));
}
try {
  await main();
} catch {
  process.stderr.write(
    "Avaliação interrompida. Confira as opções, o banco de fixtures e o ambiente.\n",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
