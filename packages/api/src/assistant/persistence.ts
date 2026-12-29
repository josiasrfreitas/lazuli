import { randomUUID } from "node:crypto";
import type { TransactionClient } from "@lazuli/db";
import type { JsonValue } from "../catalog/definition.js";
import type { Input } from "./calculation/contract.js";
import type { Exchange, History } from "./history.js";
import {
  createConversation,
  exportConversation,
  importConversation,
  type ConversationSnapshot,
  type Session,
} from "./session.js";
import { AssistantError } from "./failure.js";
import { unrecordedLapisModel } from "./models.js";

import { lifetime, maxBytes } from "./retention.js";
const cleanupBatch = 32;
type Payload = {
  snapshot: ConversationSnapshot;
  messages: History["messages"];
  model?: string;
  archive: (Omit<Exchange, "calls"> & { calls: [string, Input][] })[];
};
export type Active = { local: string; history: History; ordinal: number };
export async function cleanup(tx: TransactionClient, now: Date): Promise<void> {
  await tx.$executeRaw`DELETE FROM "AssistantTurn" WHERE ("session_id","ordinal") IN (
 SELECT "session_id","ordinal" FROM "AssistantTurn" WHERE expires_at <= ${now}
 ORDER BY expires_at LIMIT ${cleanupBatch} FOR UPDATE SKIP LOCKED)`;
}
export async function restore(session: Session, sessionId?: string): Promise<Active> {
  if (!sessionId)
    return {
      local: await createConversation(session),
      history: { messages: [], archive: [] },
      ordinal: 0,
    };
  if (!session.staffUser) throw new Error("Missing session");
  const row = await session.db.assistantTurn.findFirst({
    where: {
      sessionId,
      session: {
        version: "LAPIS",
        staffUserId: session.staffUser.id,
        role: session.staffUser.role,
        deletedAt: null,
      },
      expiresAt: { gt: session.now ?? new Date() },
    },
    select: { ordinal: true, payload: true },
  });
  if (!row) throw new AssistantError("expired");
  const {
    snapshot,
    messages,
    archive,
    model = unrecordedLapisModel,
  } = row.payload as typeof row.payload & Payload;
  // Imports are isolated even from simultaneous window reads on this replica.
  const local = await importConversation(session, { ...snapshot, conversationId: randomUUID() });
  return {
    local,
    ordinal: row.ordinal + 1,
    history: {
      messages,
      model,
      archive: archive.map((entry) => ({ ...entry, calls: new Map(entry.calls) })),
    },
  };
}
export async function serialize(session: Session, { local, history }: Active): Promise<string> {
  const payload: Payload = {
    snapshot: await exportConversation(session, local),
    messages: history.messages,
    ...(history.model ? { model: history.model } : {}),
    archive: history.archive.map((entry) => ({ ...entry, calls: [...entry.calls] })),
  };
  const value = JSON.stringify(payload);
  if (Buffer.byteLength(value) > maxBytes) throw new AssistantError("size");
  return value;
}
// Replace the entire checkpoint atomically. The archive and all rN results appear once
// per conversation, so the database row limit also caps the conversation.
export async function save(
  tx: TransactionClient,
  {
    sessionId,
    ordinal,
    value,
    now,
  }: { sessionId: string; ordinal: number; value: string; now: Date },
): Promise<void> {
  const [row] = await tx.$queryRaw<
    { bytes: number }[]
  >`SELECT octet_length(${value}::jsonb::text) AS bytes`;
  if (!row || row.bytes > maxBytes) throw new AssistantError("size");
  if (ordinal > 0) {
    const removed = await tx.assistantTurn.deleteMany({
      where: { sessionId, ordinal: ordinal - 1, expiresAt: { gt: now } },
    });
    if (removed.count !== 1) throw new AssistantError("expired");
  }
  await tx.assistantTurn.create({
    data: {
      sessionId,
      ordinal,
      payload: JSON.parse(value) as Record<string, JsonValue>,
      expiresAt: new Date(now.getTime() + lifetime),
    },
  });
  await tx.chatSession.update({ where: { id: sessionId }, data: { lastActiveAt: now } });
}
