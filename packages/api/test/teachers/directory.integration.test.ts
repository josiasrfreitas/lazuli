import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createCaller, type StaffUser } from "@lazuli/api";
import { db } from "@lazuli/db";

// A token no seed name carries, so every query below sees only this file's teachers.
const PREFIX = "Zqdiretorio";
const NOW = new Date("2093-03-10T15:00:00.000Z");
const DAY_MS = 86_400_000;

const ids = {
  active: randomUUID(),
  legacy: randomUUID(),
  disabled: randomUUID(),
  leaving: randomUUID(),
  departed: randomUUID(),
  deleted: randomUUID(),
  profileDeleted: randomUUID(),
};
const caller = (staffUser: StaffUser | null): ReturnType<typeof createCaller> =>
  createCaller({ db, now: NOW, staffUser });
const staff = (role: StaffUser["role"]): StaffUser => ({
  id: randomUUID(),
  name: `${PREFIX} ator`,
  email: `${PREFIX.toLowerCase()}-${role.toLowerCase()}@example.com`,
  role,
  roles: [role],
  isEnabled: true,
});
const input = { search: PREFIX, page: 1, pageSize: 100 };

void describe("teachers.directory", () => {
  let classId = "";
  before(async () => {
    await clean();
    classId = await seed();
  });
  after(async () => {
    await clean();
    await db.$disconnect();
  });

  void it("serves the list to every administrative profile", async () => {
    for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"] as const) {
      const result = await caller(staff(role)).teachers.directory(input);
      assert.ok(
        result.rows.some((row) => row.id === ids.active),
        role,
      );
    }
  });

  void it("refuses the teaching profile and an anonymous caller", async () => {
    await assert.rejects(caller(staff("TEACHER")).teachers.directory(input), /FORBIDDEN/u);
    await assert.rejects(caller(null).teachers.directory(input), /UNAUTHORIZED/u);
  });

  void it("carries only the name, the current classes and their schedule", async () => {
    const result = await caller(staff("SECRETARY")).teachers.directory(input);
    const row = result.rows.find((item) => item.id === ids.active);
    assert.ok(row);

    assert.deepEqual(Object.keys(result).sort(), [
      "page",
      "pageCount",
      "pageSize",
      "rows",
      "total",
    ]);
    assert.deepEqual(Object.keys(row).sort(), ["classes", "id", "name"]);
    assert.equal(row.classes.length, 1);
    const [classRow] = row.classes;
    assert.ok(classRow);
    assert.deepEqual(Object.keys(classRow).sort(), ["id", "name", "scheduleSlots", "scheduleType"]);
    assert.deepEqual(
      classRow.scheduleSlots.map((slot) => Object.keys(slot).sort()),
      [["endTime", "startTime", "weekday"]],
    );
    assert.deepEqual(
      { ...row, classes: row.classes.map((item) => ({ ...item, scheduleSlots: [] })) },
      {
        id: ids.active,
        name: `${PREFIX} Ana`,
        classes: [
          { id: classId, name: `${PREFIX} turma`, scheduleType: "REGULAR", scheduleSlots: [] },
        ],
      },
    );
    assert.equal(classRow.scheduleSlots[0]?.weekday, "TUESDAY");
  });

  void it("lists the teachers that teachers.list counts as active, whatever their access", async () => {
    const directory = await caller(staff("ADMIN")).teachers.directory(input);
    const active = await caller(staff("ADMIN")).teachers.list({ ...input, active: "active" });
    const all = await caller(staff("ADMIN")).teachers.list(input);
    const idsOf = (rows: { id: string }[]): string[] => rows.map((row) => row.id).sort();

    assert.deepEqual(idsOf(directory.rows), idsOf(active.rows));
    assert.deepEqual(
      idsOf(directory.rows),
      [ids.active, ids.legacy, ids.disabled, ids.leaving].sort(),
    );
    // The full list also keeps a departed teacher; neither shows a deleted user or profile.
    assert.deepEqual(idsOf(all.rows), [...idsOf(directory.rows), ids.departed].sort());
  });
});

async function seed(): Promise<string> {
  const teacher = (id: string, name: string, extra: object = {}): Promise<unknown> =>
    db.user.create({
      data: {
        id,
        name: `${PREFIX} ${name}`,
        email: `${PREFIX.toLowerCase()}-${id}@example.com`,
        role: "TEACHER",
        isEnabled: true,
        ...extra,
      },
    });
  const profile = (data: object = {}): object => ({ teacherProfile: { create: data } });
  await teacher(ids.active, "Ana", profile());
  await teacher(ids.legacy, "Bia");
  await teacher(ids.disabled, "Caio", { isEnabled: false, ...profile() });
  await teacher(
    ids.leaving,
    "Davi",
    profile({ departureDate: new Date(NOW.getTime() + 30 * DAY_MS) }),
  );
  await teacher(
    ids.departed,
    "Eva",
    profile({ departureDate: new Date(NOW.getTime() - 30 * DAY_MS) }),
  );
  await teacher(ids.deleted, "Fabio", { deletedAt: NOW, ...profile() });
  await teacher(ids.profileDeleted, "Gil", profile({ deletedAt: NOW }));

  const line = await db.productLine.create({
    data: { key: `${PREFIX.toLowerCase()}_line`, name: `${PREFIX} linha`, status: "ACTIVE" },
  });
  const track = await db.track.create({
    data: { name: `${PREFIX} trilha`, productLineId: line.id, status: "ACTIVE" },
  });
  const stage = await db.stage.create({
    data: { internalCode: "ZQDIR", name: `${PREFIX} estágio`, sequence: 1, trackId: track.id },
  });
  const semester = await db.period.create({
    data: {
      name: `${PREFIX} semestre`,
      startDate: new Date("2093-02-01T00:00:00.000Z"),
      endDate: new Date("2093-06-30T00:00:00.000Z"),
    },
  });
  const created = await db.class.create({
    data: {
      capacity: 12,
      format: "IN_PERSON",
      internalCode: `${PREFIX} turma`,
      portalClassName: `${PREFIX} turma`,
      scheduleType: "REGULAR",
      semesterId: semester.id,
      sharedStageId: stage.id,
      teacherId: ids.active,
      year: 2093,
      scheduleSlots: {
        create: {
          weekday: "TUESDAY",
          startTime: new Date("1970-01-01T14:00:00.000Z"),
          endTime: new Date("1970-01-01T15:30:00.000Z"),
        },
      },
    },
  });
  return created.id;
}

async function clean(): Promise<void> {
  const classScope = { semester: { name: { startsWith: PREFIX } } };
  await db.classScheduleSlot.deleteMany({ where: { class: classScope } });
  await db.class.deleteMany({ where: classScope });
  await db.period.deleteMany({ where: { name: { startsWith: PREFIX } } });
  await db.stage.deleteMany({ where: { internalCode: "ZQDIR" } });
  await db.track.deleteMany({ where: { name: { startsWith: PREFIX } } });
  await db.productLine.deleteMany({ where: { key: `${PREFIX.toLowerCase()}_line` } });
  const users = { name: { startsWith: PREFIX } };
  await db.teacherProfile.deleteMany({ where: { user: users } });
  await db.user.deleteMany({ where: users });
}
