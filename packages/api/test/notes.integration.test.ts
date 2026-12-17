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
    await db.noteRevision.deleteMany({ where: { note: owner } });
    await db.note.deleteMany({ where: owner });
    await db.student.delete({ where: { id: studentId } });
    await db.user.delete({ where: { id: staffUser.id } });
  });
  const caller = (role: StaffUser["role"]) =>
    notesRouter.createCaller({ db, staffUser: { ...staffUser, role } });
  const admin = caller("ADMIN");
  const personal = await admin.create({ owner, subject: "PERSONAL", body: "texto" });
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
  const results = await Promise.allSettled(
    ["a", "b"].map((body) => admin.edit({ ...personal, body, subject: "FINANCIAL" })),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected")?.reason.code, "CONFLICT");
  assert.equal((await caller("SECRETARY").history(personal)).length, 2);
  assert.deepEqual(await caller("COORDINATOR").history(personal), []);
  await assert.rejects(admin.create({ owner, body: "<img src=x>" }), { code: "BAD_REQUEST" });
});
