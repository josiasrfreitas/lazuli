import { calculate } from "../../src/assistant/calculation/index.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import type { Results } from "../../src/assistant/result.js";
import {
  createConversation,
  forgetConversation,
  openConversation,
  type Conversation,
  type Session,
} from "../../src/assistant/session.js";
import type { Reading, Turn } from "./lab-questions.js";
import type { Truth } from "./lab-score.js";

/** Runs something over a conversation of its own and lets go of it: only a few are kept at a time. */
export async function within<T>(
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

async function numbersOf(reading: Reading, conversation: Conversation): Promise<Truth> {
  const results: Results = new Map();
  let last = "";
  for (const [tool, input] of reading.calls) {
    const saved =
      tool === "consultar"
        ? await conversation.read(input as Parameters<Conversation["read"]>[0])
        : await conversation.keep(
            await calculate(input as Input, { results, engine: "ladder", groups: new Map() }),
            input.ids as string[],
          );
    results.set(saved.id, saved.result);
    last = saved.id;
  }
  const rows = results.get(last)?.rows ?? [];
  if (rows.length === 0) throw new Error(`No numbers for ${reading.name}`);
  return {
    name: reading.name,
    accepted: reading.accepted,
    values: rows.flatMap((row) => reading.columns.map((name) => Number(row[name]))),
    ...(reading.months ? { months: rows.map((row) => String(row.mes)) } : {}),
  };
}

const known = new Map<Turn, Promise<Truth[]>>();
async function readAll(readings: readonly Reading[], session: Session): Promise<Truth[]> {
  const truths: Truth[] = [];
  for (const reading of readings)
    truths.push(await within(session, (conversation) => numbersOf(reading, conversation)));
  return truths;
}
/** The right numbers, read once: they are the same for every level and every round. */
export function truthOf(turn: Turn, session: Session): Promise<Truth[]> {
  const numbers = known.get(turn) ?? readAll(turn.truth ?? [], session);
  known.set(turn, numbers);
  return numbers;
}
