import { authorizedAttachment, receiveNoteFile } from "../src/notes/files.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { db } from "@lazuli/db";
import { notesRouter } from "../src/notes/router.js";
import type { StaffUser } from "../src/trpc/context.js";

test("note scope, history and competing writers", async (t) => {
  const staffUser = await db.user.create({
    data: { role: "ADMIN", name: "Notes", email: randomUUID() + "@example.test" },
  });
  const { id: studentId } = await db.student.create({ data: { fullName: "Notes" } });
  const owner = { studentId };
  t.after(async () => {
    await db.noteAttachment.deleteMany({ where: { note: owner } });
    await db.storedFile.deleteMany({ where: { uploaderId: staffUser.id } });
    await db.noteRevision.deleteMany({ where: { note: owner } });
    await db.note.deleteMany({ where: owner });
    await db.student.delete({ where: { id: studentId } });
    await db.user.delete({ where: { id: staffUser.id } });
  });
  const caller = (role: StaffUser["role"]) =>
    notesRouter.createCaller({ db, staffUser: { ...staffUser, role } });
  const admin = caller("ADMIN");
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
    ["SECRETARY", 3],
  ] as const) {
    assert.equal(await caller(role).count(owner), count);
    assert.equal((await caller(role).list(owner)).length, count);
  }
  await assert.rejects(caller("TEACHER").count(owner), { code: "FORBIDDEN" });
  await assert.rejects(caller("SECRETARY").create({ owner, subject: "PERSONAL", body: "x" }), {
    code: "FORBIDDEN",
  });
  assert.deepEqual(await caller("SECRETARY").history(personal), []);
  for (const role of ["TEACHER", "SECRETARY", "ADMIN", "SYSTEM_ADMIN", "COORDINATOR"] as const) {
    const access = authorizedAttachment({ db, staffUser: { ...staffUser, role } }, file.id);
    if (role === "TEACHER" || role === "SECRETARY")
      await assert.rejects(access, { code: "NOT_FOUND" });
    else assert.equal((await access).key, file.key);
  }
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
    assert.equal((await receiveNoteFile({ staffUser, db }, request)).status, 400);
  }
  const results = await Promise.allSettled(
    ["a", "b"].map((body) => admin.edit({ ...personal, body, subject: "FINANCIAL" })),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected")?.reason.code, "CONFLICT");
  assert.equal((await caller("SECRETARY").history(personal)).length, 2);
  assert.deepEqual(await caller("COORDINATOR").history(personal), []);
  const removed = await admin.edit({
    id: personal.id,
    version: 2,
    subject: "GENERAL",
    body: "a",
    fileIds: [],
  });
  await assert.rejects(authorizedAttachment({ staffUser, db }, file.id), { code: "NOT_FOUND" });
  await admin.edit({ ...removed, subject: "GENERAL", body: "a", fileIds: [file.id] });
  assert.equal((await authorizedAttachment({ staffUser, db }, file.id)).key, file.key);
  const latest = { id: personal.id, version: 4 };
  await admin.remove(latest);
  assert.equal(await admin.count(owner), 3);
  await admin.restore(latest);
  assert.equal((await authorizedAttachment({ staffUser, db }, file.id)).key, file.key);
  await assert.rejects(admin.create({ owner, body: "<img src=x>" }), { code: "BAD_REQUEST" });
});
