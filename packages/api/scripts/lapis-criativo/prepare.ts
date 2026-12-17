/*
 * Reads the results of every question from the local fixture and writes them down, so the paid
 * runs compare answers over the same data and never touch a database. No model is called.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Session } from "../../src/assistant/session.js";
import { currentActor } from "../../src/assistant/actor.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import type { Result } from "../../src/assistant/result.js";
import {
  createConversation,
  openConversation,
  type Conversation,
} from "../../src/assistant/session.js";
import type { Dataset, Prepared, Step, Windows } from "./data.js";
import { DATA, FOLDER } from "./files.js";
import { questions, type Question } from "./questions.js";

const PERSON = "{aluno}";
const EVERY_ROW = 5000;

async function call(
  conversation: Conversation,
  {
    tool,
    input,
    results,
  }: { tool: Step["tool"]; input: Record<string, unknown>; results: Record<string, Result> },
): Promise<{ id: string; result: Result }> {
  if (tool === "consultar") return conversation.read(input as Parameters<Conversation["read"]>[0]);
  const ids = input.ids as string[];
  const result = await calculate(input as Input, {
    results: new Map(ids.map((id) => [id, results[id]!])),
    engine: "ladder",
    groups: new Map(),
    signal: new AbortController().signal,
  });
  return conversation.keep(result, ids);
}

async function windowsOf(
  conversation: Conversation,
  { id: conversationId, results }: { id: string; results: Record<string, Result> },
): Promise<Windows> {
  const windows: Windows = {};
  for (const [id, result] of Object.entries(results)) {
    const { columns, rows, total, totals } = await conversation.window({
      conversation: conversationId,
      result: id,
      columns: result.columns.map((column) => column.name),
      offset: 0,
      limit: EVERY_ROW,
    });
    windows[id] = { columns, rows, total, ...(totals ? { totals } : {}) };
  }
  return windows;
}

async function prepare(
  session: Session,
  { question, person }: { question: Question; person: string },
): Promise<Prepared> {
  const id = await createConversation(session);
  const conversation = await openConversation(session, id, {
    signal: new AbortController().signal,
  });
  const spoken = question.question.replace(PERSON, person);
  const masked = await conversation.mask(spoken);
  const alias = /ALUNO_\d+/u.exec(masked)?.[0] ?? PERSON;
  const results: Record<string, Result> = {};
  const steps: Step[] = [];
  for (const [tool, raw] of question.calls) {
    const input = JSON.parse(JSON.stringify(raw).replaceAll(PERSON, alias)) as Record<
      string,
      unknown
    >;
    const saved = await call(conversation, { tool, input, results });
    results[saved.id] = saved.result;
    steps.push({ tool, input, result: saved.id });
  }
  const windows = await windowsOf(conversation, { id, results });
  process.stdout.write(
    `${question.id}: ${Object.entries(results)
      .map(([key, { total }]) => `${key}=${String(total)}`)
      .join(" ")}\n`,
  );
  return { id: question.id, question: spoken, masked, steps, results, windows };
}

/** Somebody of the fixture with a history to tell: the most marked absences this semester. */
async function somebody({ db }: Session): Promise<string> {
  const person = await db.student.findFirstOrThrow({
    where: { deletedAt: null, pedagogicalOccurrences: { some: {} } },
    orderBy: { createdAt: "asc" },
    select: { fullName: true },
  });
  return person.fullName;
}

async function main(): Promise<void> {
  const { db, getDatabaseUrl } = await import("@lazuli/db");
  // The fixture of a worktree: never a copy of a school.
  if (!/^\/lazuli_assistente_(?:tela|motor)$/u.test(new URL(getDatabaseUrl()).pathname))
    throw new Error("Only the assistant's own fixtures are read here");
  const staffUser = await db.user.findUniqueOrThrow({ where: { email: "sistema@lazuli.local" } });
  const session = { db, staffUser } as Session;
  const person = await somebody(session);
  const prepared: Prepared[] = [];
  for (const question of questions) prepared.push(await prepare(session, { question, person }));
  const id = await createConversation(session);
  const conversation = await openConversation(session, id, {
    signal: new AbortController().signal,
  });
  const { role, semester } = await currentActor(session);
  const dataset: Dataset = {
    preparedAt: new Date().toISOString(),
    actor: { role, semester },
    catalog: await conversation.catalog(),
    questions: prepared,
  };
  mkdirSync(path.dirname(DATA), { recursive: true });
  writeFileSync(DATA, JSON.stringify(dataset));
  process.stdout.write(`${DATA}\n${FOLDER}\n`);
  await db.$disconnect();
}

await main();
