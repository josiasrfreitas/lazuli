import type { ModelMessage } from "ai";
import type { Context } from "../trpc/context.js";
const MAX_HISTORY_TURNS = 6;
const MESSAGES_PER_TURN = 2;
const HISTORY_BYTES = 5000;
export async function readHistory(
  db: Pick<Context["db"], "chatMessage">,
  sessionId: string,
): Promise<ModelMessage[]> {
  const rows = await db.chatMessage.findMany({
    where: { sessionId, deletedAt: null },
    select: { role: true, text: true },
    orderBy: { position: "desc" },
    take: MAX_HISTORY_TURNS * MESSAGES_PER_TURN,
  });
  const messages: ModelMessage[] = [];
  let remaining = HISTORY_BYTES;
  for (const row of rows) {
    remaining -= Buffer.byteLength(row.text);
    if (remaining < 0) break;
    if (row.text)
      messages.unshift({ role: row.role === "USER" ? "user" : "assistant", content: row.text });
  }
  return messages;
}
