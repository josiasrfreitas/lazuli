/*
 * Asks the same questions at N0, N1 and N2 and writes down what each one answered, what it cost and
 * how long it took. Paid: it uses the bench's model, key and ledger. `--ensaio` runs the whole path
 * with a scripted model, free and offline.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { createReservedAssistantModel } from "@lazuli/integrations/chat-model";

import { currentActor } from "../../src/assistant/actor.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import { lunaLabEnabled } from "../../src/assistant/config.js";
import type { History } from "../../src/assistant/history.js";
import { labReserve } from "../../src/assistant/lab-budget.js";
import { chartColumns } from "../../src/assistant/chart.js";
import type { ResultWindow } from "../../src/assistant/answer.js";
import { meter, type Usage } from "../../src/assistant/meter.js";
import type { Results } from "../../src/assistant/result.js";
import {
  createConversation,
  forgetConversation,
  openConversation,
  type Conversation,
  type Session,
} from "../../src/assistant/session.js";
import { FOLDER } from "./files.js";
import { levels, type Level } from "./lab-levels.js";
import { ask, type Answered, type Bench } from "./lab-loop.js";
import { rehearsalModel } from "./lab-offline.js";
import { talks, type Talk, type Turn } from "./lab-questions.js";
import { found, shapeOf } from "./lab-score.js";

const luna = "gpt-6-luna";
const permissions = 0o600;
type Spent = Usage & { costUsd: number };
type Row = {
  level: Level;
  talk: string;
  question: string;
  ok: boolean;
  shapes: string[];
  right: { right: number; of: number } | null;
  problems: string[];
  repaired: boolean;
  ms: number;
  steps: Spent[];
  costUsd: number;
  calls: Answered["calls"];
  raw: string;
  parts: Answered["parts"];
  /** What the screen reads for each part, in the same order; null where a part carries its own. */
  windows: (ResultWindow | null)[];
  error?: string;
};

const { values: options } = parseArgs({
  // pnpm hands its own separator over.
  args: process.argv.slice(2).filter((argument) => argument !== "--"),
  options: {
    ensaio: { type: "boolean", default: false },
    niveis: { type: "string", default: levels.join(",") },
    conversas: { type: "string", default: talks.map(({ id }) => id).join(",") },
  },
});

/** Runs something over a conversation of its own and lets go of it: only a few are kept at a time. */
async function within<T>(
  session: Session,
  run: (conversation: Conversation, id: string) => Promise<T>,
): Promise<T> {
  const id = await createConversation(session);
  try {
    return await run(
      await openConversation(session, id, { signal: new AbortController().signal }),
      id,
    );
  } finally {
    await forgetConversation(session, id);
  }
}

type Truth = NonNullable<Turn["truth"]>;
async function numbersOf(truth: Truth, conversation: Conversation): Promise<number[]> {
  const results: Results = new Map();
  let last = "";
  for (const [tool, input] of truth.calls) {
    const saved =
      tool === "consultar"
        ? await conversation.read(input as Parameters<Conversation["read"]>[0])
        : await conversation.keep(
            await calculate(input as Input, { results, engine: "ladder" }),
            input.ids as string[],
          );
    results.set(saved.id, saved.result);
    last = saved.id;
  }
  const rows = results.get(last)?.rows ?? [];
  return rows.flatMap((row) => truth.columns.map((name) => Number(row[name])));
}

const known = new Map<Truth, Promise<number[]>>();
/** The right numbers, read once: they are the same for every level. */
async function truthOf({ truth }: Turn, session: Session): Promise<number[] | null> {
  if (!truth) return null;
  const numbers =
    known.get(truth) ?? within(session, (conversation) => numbersOf(truth, conversation));
  known.set(truth, numbers);
  return numbers;
}

/** The model for one question, with its own reservations in the bench's ledger. */
function paid(spent: Spent[]): Pick<Bench, "model" | "finish"> & { close: () => Promise<void> } {
  const reserve = labReserve();
  const { beforeSend, finish, close } = meter(luna, async (ceiling) => {
    const settle = await reserve(ceiling);
    return async (costUsd, usage) => {
      await settle(costUsd, usage);
      spent.push({ ...usage, costUsd });
    };
  });
  return {
    model: createReservedAssistantModel(luna, { beforeSend, shareTraffic: false }),
    finish,
    close,
  };
}
function rehearsed(level: Level): ReturnType<typeof paid> {
  const done = (): Promise<void> => Promise.resolve();
  return { model: rehearsalModel(level), finish: done, close: done };
}

type Place = { session: Session; level: Level; talk: Talk; conversation: Conversation; id: string };
const everyRow = 500;
function windowsOf(
  parts: Answered["parts"],
  { conversation, id }: Pick<Place, "conversation" | "id">,
): Promise<(ResultWindow | null)[]> {
  return Promise.all(
    parts.map((part) => {
      if (!part || !("type" in part) || (part.type !== "chart" && part.type !== "table"))
        return null;
      const columns = part.type === "table" ? part.columns : chartColumns(part);
      return conversation.window({
        conversation: id,
        result: part.result,
        columns,
        offset: 0,
        limit: everyRow,
      });
    }),
  );
}
type Memory = { history: History; said: string[] };
async function answer(
  turn: Turn,
  { place, memory }: { place: Place; memory: Memory },
): Promise<Row> {
  const { session, level, talk, conversation, id } = place;
  const { question } = turn;
  const truth = await truthOf(turn, session);
  const steps: Spent[] = [];
  const { close, ...model } = options.ensaio ? rehearsed(level) : paid(steps);
  const start = performance.now();
  const base = { level, talk: talk.id, question };
  const spent = (): Pick<Row, "ms" | "steps" | "costUsd"> => ({
    ms: Math.round(performance.now() - start),
    steps,
    costUsd: steps.reduce((sum, step) => sum + step.costUsd, 0),
  });
  try {
    const actor = await currentActor(session);
    const bench = { level, conversation, actor, ...model };
    const { results, ...told } = await ask(question, { bench, ...memory });
    const windows = await windowsOf(told.parts, { conversation, id });
    const right = truth && found(truth, { parts: told.parts, results });
    return {
      ...base,
      ok: true,
      shapes: told.parts.map(shapeOf),
      right,
      windows,
      ...told,
      ...spent(),
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    const none = {
      shapes: [],
      right: null,
      problems: [],
      repaired: false,
      calls: [],
      parts: [],
      windows: [],
    };
    return { ...base, ok: false, ...none, raw: "", error: reason, ...spent() };
  } finally {
    await close();
  }
}

const sum = (rows: readonly Row[], of: (row: Row) => number): number =>
  rows.reduce((total, row) => total + of(row), 0);
function summary(rows: readonly Row[]): object[] {
  return levels.flatMap((level) => {
    const mine = rows.filter((row) => row.level === level);
    if (mine.length === 0) return [];
    const tokens = (of: (step: Spent) => number): number =>
      Math.round(
        sum(mine, (row) => row.steps.reduce((all, step) => all + of(step), 0)) / mine.length,
      );
    return [
      {
        nivel: level,
        respondeu: `${String(mine.filter(({ ok }) => ok).length)}/${String(mine.length)}`,
        numeros_certos: `${String(sum(mine, ({ right }) => right?.right ?? 0))}/${String(sum(mine, ({ right }) => right?.of ?? 0))}`,
        recusas: sum(mine, ({ problems }) => problems.length),
        segundos: Number((sum(mine, ({ ms }) => ms) / mine.length / 1000).toFixed(1)),
        entrada: tokens((step) => step.inputTokens - step.cachedInputTokens),
        em_cache: tokens((step) => step.cachedInputTokens),
        saida: tokens((step) => step.outputTokens),
        custo_usd: Number(sum(mine, ({ costUsd }) => costUsd).toFixed(4)),
      },
    ];
  });
}

async function main(): Promise<void> {
  if (!options.ensaio && !lunaLabEnabled())
    throw new Error(
      "Set ASSISTANT_LAB_MODEL=gpt-6-luna, LAZULI_ENV=local and NODE_ENV=development",
    );
  const { db, getDatabaseUrl } = await import("@lazuli/db");
  const url = new URL(getDatabaseUrl());
  // The fixtures of the assistant's worktrees: never a copy of a school.
  if (url.hostname !== "localhost" || !/^\/lazuli_assistente_(?:tela|motor)$/u.test(url.pathname))
    throw new Error("Only the assistant's own fixtures are read here");
  if (await db.user.count({ where: { NOT: { email: { endsWith: "@lazuli.local" } } } }))
    throw new Error("Unexpected staff directory");
  const staffUser = await db.user.findUniqueOrThrow({ where: { email: "sistema@lazuli.local" } });
  const session = { db, staffUser } as Session;
  const asked = levels.filter((level) => options.niveis.split(",").includes(level));
  const chosen = talks.filter(({ id }) => options.conversas.split(",").includes(id));
  const folder = path.join(FOLDER, "rodadas");
  mkdirSync(folder, { recursive: true });
  const name = new Date().toISOString().slice(0, 19).replaceAll(":", "");
  const file = path.join(folder, `${options.ensaio ? "ensaio-" : ""}${name}.json`);
  const rows: Row[] = [];
  const note = (row: Row): void => {
    rows.push(row);
    // Written at every answer: a run cut short keeps what it paid for.
    writeFileSync(file, JSON.stringify(rows, null, 2), { mode: permissions });
    const right = row.right ? ` ${String(row.right.right)}/${String(row.right.of)}` : "";
    process.stdout.write(
      `${row.level} ${row.ok ? "ok" : "FALHOU"} ${(row.ms / 1000).toFixed(1)}s${right} ${row.question.slice(0, 60)} → ${row.error ?? row.shapes.join(", ")}\n`,
    );
  };
  for (const talk of chosen)
    for (const level of asked)
      await within(session, async (conversation, id) => {
        const memory: Memory = { history: { messages: [], archive: [] }, said: [] };
        for (const turn of talk.turns)
          note(await answer(turn, { place: { session, level, talk, conversation, id }, memory }));
      });
  console.table(summary(rows));
  process.stdout.write(file + "\n");
  await db.$disconnect();
}

await main();
