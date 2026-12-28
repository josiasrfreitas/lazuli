import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import { settleRegistrations } from "@lazuli/db/registrations";
import { applyCalendarChange } from "../../src/calendar/change-apply.js";
import { emptySchool, NOW, type School } from "../support/registration-backfill.js";

const MIGRATION = new URL(
  "../../../db/prisma/migrations/20261228160000_registration_semesters/migration.sql",
  import.meta.url,
);
let school: School;
before(async () => {
  school = await emptySchool();
  await school.room(2026, 1);
  await school.room(2026, 2);
  for (const [name, year, half] of [
    ["2026.1", 2026, "01-01"],
    ["2026.2", 2026, "07-01"],
  ] as const)
    await school.database.period.updateMany({
      where: { startDate: new Date(`${year}-${half}T00:00:00Z`) },
      data: { name },
    });
});
after(async () => {
  await school.close();
  await db.$disconnect();
});

const saved = async (studentId?: string): Promise<string[]> => {
  const rows = await school.database.registrationSemester.findMany({
    where: studentId ? { registration: { studentId } } : {},
    select: { registrationId: true, semester: { select: { name: true } } },
    orderBy: [{ registrationId: "asc" }, { semester: { startDate: "asc" } }],
  });
  return rows.map(({ registrationId, semester }) =>
    studentId ? semester.name : `${registrationId} ${semester.name}`,
  );
};
async function student(
  term: [string, string] | null,
  stays: Parameters<School["stay"]>[1][] = [],
): Promise<string> {
  const id = await school.student();
  if (term) await school.contract(id, { term });
  for (const stay of stays) await school.stay(id, stay);
  await settleRegistrations(school.database, [id]);
  return id;
}
const onPage = async (id: string): Promise<string[][]> => {
  const { details } = await school.page(id);
  return Object.values(details.semesters);
};

void it("the enrollment is of the semesters it has classes in, and the page says them", async () => {
  const december = await student(["2025-12-09", "2026-07-17"], [{ entry: "2026-02-01", half: 1 }]);
  assert.deepEqual(await saved(december), ["2026.1"]);
  assert.deepEqual(await onPage(december), [["2026.1"]]);
  const year = await student(
    ["2026-01-10", "2026-12-20"],
    [
      { entry: "2026-02-01", exit: "2026-07-01", half: 1 },
      { entry: "2026-07-01", half: 2 },
    ],
  );
  assert.deepEqual(await saved(year), ["2026.1", "2026.2"]);
  const alone = await student(null, [{ entry: "2026-09-01", half: 2 }]);
  assert.deepEqual(await saved(alone), ["2026.2"]);
});

void it("another period or class changes them, and one with no contract date has none", async () => {
  const id = await student(["2026-01-10", "2026-12-20"]);
  assert.deepEqual(await saved(id), ["2026.1", "2026.2"]);
  await school.database.contract.updateMany({
    where: { studentId: id },
    data: { endsOn: new Date("2026-06-20T00:00:00Z") },
  });
  await settleRegistrations(school.database, [id]);
  assert.deepEqual(await saved(id), ["2026.1"]);
});

void it("the migration fills in what the application would, for everybody", async () => {
  await student(["2025-07-04", "2026-01-27"], [{ entry: "2026-01-05", half: 1 }]);
  await student(["2026-06-10", "2026-07-25"]);
  await student(
    ["2026-05-22", "2026-12-31"],
    [{ entry: "2026-05-22", exit: "2026-06-05", half: 1 }],
  );
  await student(["2024-01-10", "2024-12-20"]);
  // Neither dates nor class: of no semester at all, and not of every one.
  const bare = await school.student();
  await school.database.registration.create({ data: { studentId: bare } });
  await settleRegistrations(school.database, [bare]);
  assert.deepEqual(await saved(bare), []);
  const left = await saved();
  await school.database.registrationSemester.deleteMany();
  const fill = readFileSync(MIGRATION, "utf8").split("-- The ones already on record")[1]!;
  await school.database.$executeRawUnsafe(fill.slice(fill.indexOf("WITH span")));
  assert.ok(left.length > 0);
  assert.deepEqual(await saved(), left);
});

void it("a contract nobody saved the enrollment of is of the semesters until it ended", async () => {
  const id = await school.student();
  await school.contract(id, { term: ["2026-01-10", "2026-12-20"], endedOn: "2026-06-25" });
  assert.deepEqual(await saved(id), []);
  assert.deepEqual(await onPage(id), [["2026.1"]]);
});

void it("a semester registered later reaches who was already there", async () => {
  const id = await student(["2026-07-10", "2027-07-31"]);
  assert.deepEqual(await saved(id), ["2026.2"]);
  await school.database.$transaction((database) =>
    applyCalendarChange(database, {
      change: { action: "period", name: "2027.1", from: "2027-01-16", through: "2027-06-19" },
      actorId: randomUUID(),
      now: NOW,
    }),
  );
  assert.deepEqual(await saved(id), ["2026.2", "2027.1"]);
  assert.deepEqual(await onPage(id), [["2026.2", "2027.1"]]);
});
