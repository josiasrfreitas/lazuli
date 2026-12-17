import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { db } from "@lazuli/db";
import { cleanExpiredFiles } from "../src/file-cleanup.js";
void test("concurrent recovery leases failed uploads and retries storage failures", async (testContext) => {
  const user = await db.user.create({
    data: { name: "cleanup", email: randomUUID() + "@example.test", role: "ADMIN" },
  });
  const student = await db.student.create({ data: { fullName: "Cleanup" } });
  testContext.after(async () => {
    await db.noteAttachment.deleteMany({ where: { note: { studentId: student.id } } });
    await db.note.deleteMany({ where: { studentId: student.id } });
    await db.student.delete({ where: { id: student.id } });
    await db.storedFile.deleteMany({ where: { uploaderId: user.id } });
    await db.user.delete({ where: { id: user.id } });
  });
  const now = new Date("2000-01-01");
  const file = await db.storedFile.create({
    data: {
      expiresAt: now,
      uploaderId: user.id,
      bucket: "test",
      key: randomUUID(),
      byteLength: 1,
      sha256: "a",
      contentType: "application/pdf",
      fileName: "x.pdf",
    },
  });
  // Even stale file metadata must never override a live attachment.
  const linked = await db.storedFile.create({
    data: {
      ...file,
      id: randomUUID(),
      key: randomUUID(),
      state: "TRASH",
      deletedAt: now,
    },
  });
  await db.note.create({
    data: {
      studentId: student.id,
      subject: "GENERAL",
      body: "Teste",
      attachments: { create: { fileId: linked.id } },
    },
  });
  let calls = 0;
  const storage = {
    remove(): Promise<void> {
      calls++;
      if (calls === 1) return Promise.reject(new Error("Offline"));
      return Promise.resolve();
    },
  };
  await Promise.all([
    cleanExpiredFiles(db, { now, storage }),
    cleanExpiredFiles(db, { now, storage }),
  ]);
  assert.equal(calls, 1);
  await cleanExpiredFiles(db, { now: new Date(now.getTime() + 610000), storage });
  assert.equal(calls, 2);
  const linkedRow = await db.storedFile.findFirstOrThrow({
    where: { id: linked.id, deletedAt: {} },
  });
  assert.equal(linkedRow.state, "TRASH");
  const fileRow = await db.storedFile.findFirstOrThrow({ where: { id: file.id, deletedAt: {} } });
  assert.equal(fileRow.state, "PURGED");
});
