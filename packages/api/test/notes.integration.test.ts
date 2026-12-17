import { TRPCError } from "@trpc/server";
import { literalNote } from "./support/note-text.js";
import { authorizedAttachment, receiveNoteFile } from "../src/notes/files.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { db } from "@lazuli/db";
import { notesRouter } from "../src/notes/router.js";
import type { StaffUser } from "../src/trpc/context.js";

void test("note scope, history and competing writers", async (testContext) => {
  const staffUser = await db.user.create({
    data: { role: "ADMIN", name: "Notes", email: randomUUID() + "@example.test" },
  });
  const { id: studentId } = await db.student.create({ data: { fullName: "Notes" } });
  const owner = { studentId };
  testContext.after(async () => {
    await db.noteAttachment.deleteMany({ where: { note: owner } });
    await db.storedFile.deleteMany({ where: { uploaderId: staffUser.id } });
    await db.noteRevision.deleteMany({ where: { note: owner } });
    await db.note.deleteMany({ where: owner });
    await db.student.delete({ where: { id: studentId } });
    await db.user.delete({ where: { id: staffUser.id } });
  });
  const caller = (role: StaffUser["role"]): ReturnType<typeof notesRouter.createCaller> =>
    notesRouter.createCaller({ db, staffUser: { ...staffUser, role } });
  const admin = caller("ADMIN");
  for (const client of ["chat", "cli"] as const) {
    await assert.rejects(notesRouter.createCaller({ db, staffUser, client }).list(owner), {
      code: "FORBIDDEN",
    });
  }
  await assert.rejects(
    admin.create({ owner, body: "texto", fileIds: Array.from({ length: 11 }, () => randomUUID()) }),
    { code: "BAD_REQUEST" },
  );
  const file = await db.storedFile.create({
    data: {
      state: "READY",
      expiresAt: new Date(Date.now() + 60000),
      uploaderId: staffUser.id,
      key: randomUUID(),
      bucket: "test",
      sha256: "a",
      fileName: "x.pdf",
      byteLength: 5,
      contentType: "application/pdf",
    },
  });
  const personal = await admin.create({
    owner,
    subject: "PERSONAL",
    body: "texto",
    fileIds: [file.id],
  });
  for (const subject of ["GENERAL", "FINANCIAL", "PEDAGOGICAL"])
    await admin.create({ owner, subject, body: "texto" });
  for (const [role, count] of [
    ["ADMIN", 4],
    ["SYSTEM_ADMIN", 4],
    ["COORDINATOR", 3],
    ["SECRETARY", 2],
  ] as const) {
    assert.equal(await caller(role).count(owner), count);
    const list = await caller(role).list(owner);
    assert.equal(list.length, count);
  }
  await assert.rejects(caller("TEACHER").count(owner), { code: "FORBIDDEN" });
  await assert.rejects(caller("SECRETARY").create({ owner, subject: "PERSONAL", body: "x" }), {
    code: "FORBIDDEN",
  });
  assert.deepEqual(await caller("SECRETARY").history(personal), []);
  await checkPersonalFile(staffUser, file);
  await rejectInvalidUploads(staffUser);
  for (const [role, subject] of [
    ["COORDINATOR", "PERSONAL"],
    ["SECRETARY", "FINANCIAL"],
  ] as const) {
    await assert.rejects(caller(role).create({ owner, subject, body: "x" }), { code: "FORBIDDEN" });
    assert.deepEqual(await caller(role).history(personal), []);
    const visible = await caller(role).list(owner);
    assert.ok(visible.every((row) => row.subject !== subject));
  }
  const results = await Promise.allSettled(
    ["a", "b"].map((body) => admin.edit({ ...personal, body, subject: "FINANCIAL" })),
  );
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const rejected = results.find((result) => result.status === "rejected");
  assert.ok(rejected);
  assert.ok(rejected.reason instanceof TRPCError);
  assert.equal(rejected.reason.code, "CONFLICT");
  const revisions = await caller("COORDINATOR").history(personal);
  assert.equal(revisions.length, 2);
  assert.deepEqual(await caller("SECRETARY").history(personal), []);
  await assert.rejects(
    authorizedAttachment({ db, staffUser: { ...staffUser, role: "SECRETARY" } }, file.id),
    { code: "NOT_FOUND" },
  );
  const readable = await authorizedAttachment(
    { db, staffUser: { ...staffUser, role: "COORDINATOR" } },
    file.id,
  );
  assert.equal(readable.key, file.key);
  await assert.rejects(
    caller("SECRETARY").edit({ id: personal.id, version: 2, subject: "GENERAL", body: "x" }),
    { code: "NOT_FOUND" },
  );
  await assert.rejects(
    caller("COORDINATOR").edit({ id: personal.id, version: 2, subject: "PERSONAL", body: "x" }),
    { code: "FORBIDDEN" },
  );
  const financial = await caller("COORDINATOR").create({ owner, subject: "FINANCIAL", body: "x" });
  await caller("COORDINATOR").remove(financial);
  const removed = await admin.edit({
    id: personal.id,
    version: 2,
    subject: "GENERAL",
    body: "a",
    fileIds: [],
  });
  await assert.rejects(authorizedAttachment({ staffUser, db }, file.id), { code: "NOT_FOUND" });
  await admin.edit({ ...removed, subject: "GENERAL", body: "a", fileIds: [file.id] });
  const reattached = await authorizedAttachment({ staffUser, db }, file.id);
  assert.equal(reattached.key, file.key);
  const colleague = notesRouter.createCaller({
    db,
    staffUser: { ...staffUser, id: randomUUID(), role: "SECRETARY" },
  });
  await assert.rejects(colleague.remove({ id: personal.id, version: 4 }), { code: "FORBIDDEN" });
  const latest = { id: personal.id, version: 4 };
  await admin.remove(latest);
  assert.equal(await admin.count(owner), 3);
  await admin.restore(latest);
  const restored = await authorizedAttachment({ staffUser, db }, file.id);
  assert.equal(restored.key, file.key);
  const literal = await admin.create({ owner, body: literalNote });
  const notes = await admin.list(owner);
  assert.equal(notes.find((note) => note.id === literal.id)?.body, literalNote);
  const [first] = await admin.history(literal);
  assert.equal(first?.body, literalNote);
  for (const body of ["   ", "a".repeat(20_001), "x\0y"])
    await assert.rejects(admin.create({ owner, body }), { code: "BAD_REQUEST" });
});

async function rejectInvalidUploads(staffUser: StaffUser): Promise<void> {
  for (const [fileName, body] of [
    ["x.pdf", "%PDF"],
    ["x.png", "%PDF-"],
    ["x.pdf", "bogus"],
  ] as const) {
    const contentType = "application/pdf";
    const request = new Request("https://example.test/file", {
      method: "POST",
      headers: {
        origin: "https://example.test",
        "content-type": contentType,
        "x-upload-metadata": JSON.stringify({ fileName, contentType, byteLength: 5 }),
      },
      body,
    });
    const response = await receiveNoteFile({ staffUser, db }, request);
    assert.equal(response.status, 400);
  }
}

async function checkPersonalFile(
  staffUser: StaffUser,
  file: { id: string; key: string },
): Promise<void> {
  for (const role of ["TEACHER", "SECRETARY", "ADMIN", "SYSTEM_ADMIN", "COORDINATOR"] as const) {
    const access = authorizedAttachment({ db, staffUser: { ...staffUser, role } }, file.id);
    if (role === "TEACHER" || role === "SECRETARY" || role === "COORDINATOR")
      await assert.rejects(access, { code: "NOT_FOUND" });
    else {
      const stored = await access;
      assert.equal(stored.key, file.key);
    }
  }
}
