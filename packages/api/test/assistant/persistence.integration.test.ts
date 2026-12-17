import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import { begin, enabled, finish, reserve } from "../../src/assistant/ledger.js";
import { restore, serialize } from "../../src/assistant/persistence.js";
import { forgetConversation, openConversation } from "../../src/assistant/session.js";
import { assistantResponse } from "../../src/assistant/production.js";
import {
  ADMIN,
  cleanStudentsListFixture,
  seedStudentsListFixture,
  NOW,
} from "../support/students-list-test-support.js";

const session = { db, staffUser: { ...ADMIN, role: "SYSTEM_ADMIN" as const }, now: NOW };
const where = { id: ADMIN.id };
const hour = 3_600_000;
const sessionId = crypto.randomUUID();
async function clean(): Promise<void> {
  await db.chatUsage.deleteMany({ where: { staffUserId: ADMIN.id } });
  await db.chatMessage.deleteMany({ where: { session: { staffUserId: ADMIN.id } } });
  await db.chatSession.deleteMany({ where: { staffUserId: ADMIN.id } });
  await cleanStudentsListFixture();
}
before(async () => {
  await clean();
  await seedStudentsListFixture();
  await db.user.update({ where, data: { role: "SYSTEM_ADMIN" } });
});
after(clean);
void it("requires both the existing chat grant and a separate personal opt-in", async () => {
  const denied = await assistantResponse(session, new Request("http://localhost/api/assistente"));
  assert.equal(denied.status, 403);
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  assert.equal(await enabled(db, ADMIN), false);
  await db.user.update({ where, data: { chatVersion: "CURRENT" } });
});
async function initial(): Promise<void> {
  const lease = await begin(session, { sessionId, fresh: true });
  const active = await restore(session);
  const conversation = await openConversation(session, active.local, {
    signal: new AbortController().signal,
  });
  const { id } = await conversation.read({ nome: "lista_turmas" });
  active.history.archive.push({
    question: "Turmas?",
    answer: "Turmas",
    ids: [id],
    calls: new Map([[id, { nome: "lista_turmas" }]]),
    table: id,
  });
  const value = await serialize(session, active);
  await forgetConversation(session, active.local);
  await finish(session, { lease, checkpoint: { ordinal: 0, value }, aborted: false });
}
void it("restores results across replicas, serializes turns and renews expiry only on completion", async () => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  await initial();
  const later = { ...session, now: new Date(NOW.getTime() + hour) };
  const lease = await begin(later, { sessionId, fresh: false });
  await assert.rejects(begin(later, { sessionId, fresh: false }), /running/);
  const active = await restore(later, sessionId);
  const conversation = await openConversation(later, active.local, {
    signal: new AbortController().signal,
  });
  const result = await conversation.result("r1");
  assert.equal(result.name, "lista_turmas");
  assert.equal(active.history.archive[0]?.calls.get("r1")?.nome, "lista_turmas");
  const value = await serialize(later, active);
  await forgetConversation(later, active.local);
  await finish(later, { lease, checkpoint: { ordinal: active.ordinal, value }, aborted: false });
  const saved = await db.assistantTurn.findMany({ where: { sessionId } });
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.expiresAt.getTime(), NOW.getTime() + 3 * hour);
  await assert.rejects(
    restore({ ...session, now: new Date(NOW.getTime() + 3 * hour) }, sessionId),
    /expired/,
  );
});
void it("denies over-budget requests and keeps the ceiling on an interrupted request", async () => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  const lease = await begin(session, { sessionId: crypto.randomUUID(), fresh: true });
  const hold = reserve(session, lease);
  await assert.rejects(hold(1_000_000), /budget/);
  const settle = await hold(0.01);
  await settle(0.001, {
    inputTokens: 10,
    cachedInputTokens: 2,
    outputTokens: 5,
    reasoningTokens: 1,
  });
  await hold(0.02);
  await finish(session, { lease, aborted: true });
  const row = await db.chatUsage.findUniqueOrThrow({
    where: { messageId: lease.messageId },
    include: { message: true },
  });
  assert.equal(row.message.text, "");
  assert.equal(row.modelRequests, 2);
  assert.equal(row.inputTokens, 10);
  assert.equal(row.sharedTraffic, false);
  assert.equal(Number(row.uncertainUsd), 0.02);
});
