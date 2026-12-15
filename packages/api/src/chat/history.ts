import type { Prisma } from "@lazuli/db";
import type { ModelMessage } from "ai";
import type { Context, StaffUser } from "../trpc/context.js";
import { authorizedEvidence, fitEvidence, type Evidence } from "./evidence.js";
const MAX_HISTORY_TURNS = 6;
const MESSAGES_PER_TURN = 2;
const HISTORY_BYTES = 5000;
type Entry = { role: string; text: string; toolCalls?: { input: Prisma.JsonValue }[] };
const ENVELOPE_BYTES = 64;
function restore(row: Entry, access?: StaffUser): Evidence[] | null {
  const evidence: Evidence[] = [];
  const calls = row.toolCalls ?? [];
  for (const { input } of calls) {
    if (!input || typeof input !== "object" || !("evidence" in input)) continue;
    const item =
      access && typeof input.evidence === "string"
        ? authorizedEvidence(input.evidence, access)
        : null;
    if (!item) return null;
    evidence.push(item);
  }
  return evidence;
}
export function historyMessages(rows: Entry[], access?: StaffUser): ModelMessage[] {
  const messages: ModelMessage[] = [];
  let remaining = HISTORY_BYTES;
  for (const row of rows) {
    let content = row.text;
    const evidence = restore(row, access);
    if (!evidence) return [];
    if (evidence.length > 0) {
      const bytes = Math.floor(
        (remaining - Buffer.byteLength(JSON.stringify(row.text)) - ENVELOPE_BYTES) /
          evidence.length,
      );
      content = JSON.stringify({
        evidence: evidence.map((item) => fitEvidence(item, bytes)),
        text: row.text,
      });
    } else if (row.role === "ASSISTANT" && content.startsWith('{"evidence":'))
      content = " " + content;
    remaining -= Buffer.byteLength(content);
    if (remaining < 0) break;
    if (content) messages.unshift({ role: row.role === "USER" ? "user" : "assistant", content });
  }
  return messages;
}
export async function readHistory(
  db: Pick<Context["db"], "chatMessage">,
  { sessionId, access }: { sessionId: string; access: StaffUser | undefined },
): Promise<ModelMessage[]> {
  const rows = await db.chatMessage.findMany({
    where: { sessionId, deletedAt: null },
    select: {
      role: true,
      text: true,
      toolCalls: { select: { input: true }, orderBy: { position: "asc" } },
    },
    orderBy: { position: "desc" },
    take: MAX_HISTORY_TURNS * MESSAGES_PER_TURN,
  });
  return historyMessages(rows, access);
}
