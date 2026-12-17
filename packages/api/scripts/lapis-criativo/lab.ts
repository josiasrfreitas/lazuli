/*
 * Asks the same questions at N0 and N2 and writes down what each one answered, what it cost and
 * how long it took. Paid: it uses the bench's model, key and ledger. `--ensaio` runs the whole path
 * with a scripted model, free and offline; `--ler` scores rounds already written, also for free.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { createReservedAssistantModel } from "@lazuli/integrations/chat-model";

import { currentActor } from "../../src/assistant/actor.js";
import { chartColumns } from "../../src/assistant/chart.js";
import { lunaLabEnabled } from "../../src/assistant/config.js";
import type { History } from "../../src/assistant/history.js";
import { labReserve } from "../../src/assistant/lab-budget.js";
import { meter } from "../../src/assistant/meter.js";
import type { Conversation, Session } from "../../src/assistant/session.js";
import { FOLDER } from "./files.js";
import type { Traced } from "./lab-calculate.js";
import { levels, type Level } from "./lab-levels.js";
import { ask, type Answered, type Bench } from "./lab-loop.js";
import { rehearsalModel } from "./lab-offline.js";
import { talks, type Talk, type Turn } from "./lab-questions.js";
import { scoreOf, shapeOf, type Seen } from "./lab-score.js";
import { printSummary, type Row, type Spent } from "./lab-summary.js";
import { truthOf, within } from "./lab-truth.js";

const luna = "gpt-6-luna";
const permissions = 0o600;

const { values: options } = parseArgs({
  // pnpm hands its own separator over.
  args: process.argv.slice(2).filter((argument) => argument !== "--"),
  options: {
    ensaio: { type: "boolean", default: false },
    niveis: { type: "string", default: levels.join(",") },
    conversas: { type: "string", default: talks.map(({ id }) => id).join(",") },
    /** `sem`, `com` or both: whether the model reads why a calculation failed. */
    motivo: { type: "string", default: "sem" },
    vezes: { type: "string", default: "1" },
    /** Files of earlier rounds, separated by commas. */
    ler: { type: "string" },
  },
});

/** The model for one question, with its own reservations in the bench's ledger. */
type Model = Pick<Bench, "model" | "finish"> & { close: () => Promise<void> };
function paid(spent: Spent[]): Model {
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
function rehearsed(level: Level): Model {
  const done = (): Promise<void> => Promise.resolve();
  return { model: rehearsalModel(level), finish: done, close: done };
}

type Arm = { level: Level; reasons: boolean; round: number };
type Place = Arm & { session: Session; talk: Talk; conversation: Conversation; id: string };
const everyRow = 500;
function windowsOf(
  parts: Answered["parts"],
  { conversation, id }: Pick<Place, "conversation" | "id">,
): Promise<Row["windows"]> {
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
  const { session, level, reasons, round, talk, conversation } = place;
  const truths = await truthOf(turn, session);
  const steps: Spent[] = [];
  const trace: Traced[] = [];
  const { close, ...model } = options.ensaio ? rehearsed(level) : paid(steps);
  const start = performance.now();
  const told = { level: reasons ? `${level}+motivo` : level, round, talk: talk.id, trace, steps };
  const spent = (): Pick<Row, "question" | "ms" | "costUsd"> => ({
    question: turn.question,
    ms: Math.round(performance.now() - start),
    costUsd: steps.reduce((sum, step) => sum + step.costUsd, 0),
  });
  try {
    const actor = await currentActor(session);
    const bench = { level, reasons, trace, conversation, actor, ...model };
    const { parts, raw, problems, repaired } = await ask(turn.question, { bench, ...memory });
    const taken = spent();
    const seen: Seen = { parts, windows: await windowsOf(parts, place) };
    const right = scoreOf(truths, seen);
    const shapes = parts.map((part) => shapeOf(part));
    return { ...told, ...taken, ok: true, ...seen, shapes, right, raw, problems, repaired };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    const none = { parts: [], windows: [], shapes: [], right: null, problems: [], raw: "" };
    return { ...told, ...spent(), ok: false, ...none, repaired: false, error: reason };
  } finally {
    await close();
  }
}

function lineOf(row: Row): string {
  const { level, round, ok, ms, right, question, trace } = row;
  const score = right ? ` ${String(right.right)}/${String(right.of)} ${right.reading}` : "";
  const failed = trace.filter(({ id }) => !id).length;
  const calls = failed > 0 ? ` (${String(failed)} chamadas falharam)` : "";
  const shown = row.error ?? row.shapes.join(", ");
  return `${level} ${String(round)}ª ${ok ? "ok" : "FALHOU"} ${(ms / 1000).toFixed(1)}s${score}${calls} ${question.slice(0, 60)} → ${shown}\n`;
}

async function openSession(): Promise<Session> {
  const { db, getDatabaseUrl } = await import("@lazuli/db");
  const url = new URL(getDatabaseUrl());
  // The fixtures of the assistant's worktrees: never a copy of a school.
  if (url.hostname !== "localhost" || !/^\/lazuli_assistente_(?:tela|motor)$/u.test(url.pathname))
    throw new Error("Only the assistant's own fixtures are read here");
  if (await db.user.count({ where: { NOT: { email: { endsWith: "@lazuli.local" } } } }))
    throw new Error("Unexpected staff directory");
  const staffUser = await db.user.findUniqueOrThrow({ where: { email: "sistema@lazuli.local" } });
  return { db, staffUser } as Session;
}

/** Scores rounds already written again, with what counts as right today. */
async function reread(files: string, session: Session): Promise<void> {
  const turns = talks.flatMap((talk) => talk.turns);
  const rows: Row[] = [];
  for (const [index, file] of files.split(",").entries())
    for (const row of JSON.parse(readFileSync(file, "utf8")) as Row[]) {
      const turn = turns.find(({ question }) => question === row.question);
      const right = turn && row.ok ? scoreOf(await truthOf(turn, session), row) : null;
      rows.push({ ...row, round: row.round ?? index + 1, trace: row.trace ?? [], right });
    }
  printSummary(rows);
}

function armsOf(): Arm[] {
  const asked = levels.filter((level) => options.niveis.split(",").includes(level));
  const switches = options.motivo.split(",").map((word) => word === "com");
  const rounds = Array.from({ length: Number(options.vezes) }, (_, index) => index + 1);
  return rounds.flatMap((round) =>
    asked.flatMap((level) => switches.map((reasons) => ({ level, reasons, round }))),
  );
}
async function askAll(session: Session): Promise<void> {
  const folder = path.join(FOLDER, "rodadas");
  mkdirSync(folder, { recursive: true });
  const name = new Date().toISOString().slice(0, 19).replaceAll(":", "");
  const file = path.join(folder, `${options.ensaio ? "ensaio-" : ""}${name}.json`);
  const rows: Row[] = [];
  const chosen = talks.filter(({ id }) => options.conversas.split(",").includes(id));
  // Every level answers a question before the next one, so a busy hour weighs on all of them.
  for (const talk of chosen)
    for (const arm of armsOf())
      await within(session, async (conversation, id) => {
        const memory: Memory = { history: { messages: [], archive: [] }, said: [] };
        for (const turn of talk.turns) {
          const row = await answer(turn, {
            place: { ...arm, session, talk, conversation, id },
            memory,
          });
          rows.push(row);
          // Written at every answer: a run cut short keeps what it paid for.
          writeFileSync(file, JSON.stringify(rows, null, 2), { mode: permissions });
          process.stdout.write(lineOf(row));
        }
      });
  printSummary(rows);
  process.stdout.write(file + "\n");
}

const free = options.ensaio || options.ler !== undefined;
if (!free && !lunaLabEnabled())
  throw new Error("Set ASSISTANT_LAB_MODEL=gpt-6-luna, LAZULI_ENV=local and NODE_ENV=development");
const session = await openSession();
await (options.ler ? reread(options.ler, session) : askAll(session));
await session.db.$disconnect();
