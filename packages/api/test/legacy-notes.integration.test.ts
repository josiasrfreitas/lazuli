import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { db, importLegacyNotes } from "@lazuli/db";
import { createCaller, type StaffUser } from "@lazuli/api";

void test("legacy cutover, overlapping writes and detachment", async (testContext) => {
  const users = await Promise.all(
    (["ADMIN", "SECRETARY", "COORDINATOR"] as const).map((role) =>
      db.user.create({ data: { name: role, role, email: randomUUID() + "@example.test" } }),
    ),
  );
  const caller = (role: StaffUser["role"]): ReturnType<typeof createCaller> =>
    createCaller({ db, staffUser: users.find((user) => user.role === role)! });
  const admin = caller("ADMIN"),
    secretary = caller("SECRETARY"),
    coordinator = caller("COORDINATOR");
  const { id } = await db.student.create({ data: { fullName: "Teste legado", notes: "primeira" } });
  const owner = { studentId: id };
  testContext.after(async () => {
    const actors = { in: users.map((user) => user.id) };
    await db.activityEvent.deleteMany({ where: { actorId: actors } });
    await db.noteRevision.deleteMany({ where: { note: owner } });
    await db.note.deleteMany({ where: owner });
    await db.student.delete({ where: { id } });
    await db.user.deleteMany({ where: { id: actors } });
  });
  const raw = "  <b>último</b>\n";
  await db.student.update({ where: { id }, data: { notes: raw } });
  const beforeImport = await secretary.students.byId({ id });
  assert.equal(beforeImport.notes, raw);
  const expected = { version: beforeImport.notesVersion, noteId: beforeImport.profileNoteId };
  assert.equal(await importLegacyNotes(db, id), 1);
  assert.equal(await importLegacyNotes(db, id), 0);
  const imported = await db.note.findFirstOrThrow({ where: owner });
  assert.equal(imported.body, raw);
  assert.equal(imported.authorId, null);
  assert.equal(imported.occurredAt, null);
  await secretary.students.updateNotes({ id, notes: "segunda", ...expected });
  await coordinator.students.updateNotes({ id, notes: "terceira" });
  await coordinator.students.updateNotes({ id, notes: "terceira" });
  await assert.rejects(secretary.students.updateNotes({ id, notes: "atrasada", version: 1 }), {
    code: "CONFLICT",
  });
  const history = await admin.notes.history({ id: imported.id });
  assert.deepEqual(
    history.map((item) => item.editorId),
    [users[2]!.id, users[1]!.id, null],
  );
  await admin.notes.edit({ id: imported.id, version: 3, body: "restrita", subject: "PERSONAL" });
  const empty = await secretary.students.byId({ id });
  assert.equal(empty.notes, null);
  assert.equal(empty.notesVersion, 0);
  assert.equal(empty.profileNoteId, undefined);
  await secretary.students.updateNotes({ id, notes: null });
  assert.equal(await secretary.notes.count(owner), 0);
  await Promise.all([
    secretary.students.updateNotes({ id, notes: "A" }),
    coordinator.students.updateNotes({ id, notes: "B" }),
  ]);
  const active = await secretary.notes.list(owner);
  assert.equal(active.length, 1);
  assert.equal(active[0]!.version, 2);
  const all = await admin.notes.list(owner);
  assert.equal(all.length, 2);
  await admin.notes.remove({ id: active[0]!.id, version: 2 });
  const cleared = await secretary.students.byId({ id });
  assert.equal(cleared.notes, null);
  await secretary.students.updateNotes({ id, version: 0, notes: "nova" });
  await assert.rejects(secretary.students.updateNotes({ id, ...expected, notes: "atrasada" }), {
    code: "CONFLICT",
  });
  const replacement = await secretary.students.byId({ id });
  assert.equal(replacement.notes, "nova");
  const original = await db.student.findUniqueOrThrow({ where: { id } });
  assert.equal(original.notes, raw);
});
