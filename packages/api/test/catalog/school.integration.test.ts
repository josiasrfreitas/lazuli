import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import { appRouter } from "@lazuli/api";
import { schoolReader } from "../../src/catalog/school.js";
import { schoolQueries } from "../../src/catalog/reads.js";
import { withChatToolRead } from "../../src/chat/tool-read.js";
import { Pseudonyms } from "../../src/chat/pseudonyms.js";
import {
  ADMIN,
  TEACHER,
  TEST_PREFIX,
  caller,
  seedClass,
  seedDashboardCatalog,
  seedStudent,
  ensureDashboardUsers,
  cleanDashboardDatabase,
} from "../support/dashboard-test-support.js";
import { staff } from "../support/catalog-probes.js";
const now = new Date("2084-04-12T15:00:00Z");
const screen = caller(ADMIN, now);
const reader = schoolReader({ staffUser: ADMIN, now }, (read) => withChatToolRead(db, read));
let semesterId: string;
let classId: string;
const prefix = { class: { internalCode: { startsWith: TEST_PREFIX } } };
async function cleanup(): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.pedagogicalProgress.deleteMany({ where: { enrollment: prefix } });
    await tx.enrollment.deleteMany({ where: prefix });
  });
  await db.classScheduleSlot.deleteMany({ where: prefix });
  await cleanDashboardDatabase();
}
void before(async () => {
  await cleanup();
  await ensureDashboardUsers();
  const ids = await seedDashboardCatalog();
  semesterId = ids.semesterId;
  classId = await seedClass({ ...ids, teacherId: TEACHER.id, code: "Leitor" });
  await seedClass({ ...ids, teacherId: TEACHER.id, code: "Sem horário" });
  for (const weekday of ["TUESDAY", "THURSDAY"] as const)
    await db.classScheduleSlot.create({
      data: {
        classId,
        weekday,
        startTime: new Date("1970-01-01T19:00Z"),
        endTime: new Date("1970-01-01T20:00Z"),
      },
    });
  for (const [suffix, entry] of [
    ["Atual", "2084-02-05"],
    ["Futuro", "2084-05-05"],
    ["Pausa", "2084-03-05"],
  ] as const) {
    const studentId = await seedStudent({ suffix, createdAt: now });
    await db.enrollment.create({
      data: {
        classId,
        studentId,
        entryDate: new Date(entry),
        progressRecords: {
          create: {
            stageId: ids.stageId,
            startDate: new Date(entry),
            ...(suffix === "Pausa"
              ? { endDate: new Date("2084-04-01"), endReason: "SUSPENDED" }
              : {}),
          },
        },
        ...(suffix === "Pausa"
          ? { exitDate: new Date("2084-04-01"), exitReason: "SUSPENDED" }
          : {}),
      },
    });
  }
});
void after(async () => {
  await cleanup();
  await db.$disconnect();
});
async function load(name: string, input: Record<string, unknown> = {}) {
  const result = await reader.load(name, input);
  assert.equal(result.status, "ok", name + " " + result.status);
  assert.equal(result.truncated, false);
  return result.tables.find((t) => t.name === name)!;
}
void it("mounts only reviewed application queries and refuses direct routes", async () => {
  const procedures = new Map(Object.entries(appRouter._def.procedures));
  for (const [path, query] of Object.entries(schoolQueries)) {
    assert.equal(query._def.type, "query");
    assert.equal(query, procedures.get(path));
  }
  for (const name of ["classes.list", "classes.create", "__proto__", "teachers.list"])
    assert.deepEqual(await reader.load(name), { status: "invalid" });
  assert.deepEqual(await reader.load("turmas", { page: 9 }), { status: "invalid" });
  for (const staffUser of [null, TEACHER, { ...ADMIN, isEnabled: false }]) {
    const blocked = schoolReader({ staffUser }, () => assert.fail("read before grant"));
    assert.equal(blocked.tables.length, 0);
    assert.deepEqual(await blocked.load("turmas"), { status: "denied" });
  }
});
void it("matches classes, weekly slots, roster and free seats on screen", async () => {
  const input = { semesterIds: [semesterId] };
  const list = await screen.classes.list(input);
  const table = await load("turmas", input);
  assert.equal(table.rows.length, list.total);
  assert.deepEqual(
    table.rows.map((r) => r.alunos),
    list.rows.map((row) => row.occupancy),
  );
  const slots = await load("horarios_turmas", input);
  assert.deepEqual(slots.rows.map((r) => r.dia).sort(), ["quinta-feira", "terça-feira"]);
  const seats = await screen.classes.openSeats({ semesterId });
  assert.equal((await load("vagas", { semesterId })).rows[0]!.vagas, seats.free);
  assert.equal(
    table.rows.reduce((sum, r) => sum + Number(r.vagas), 0),
    seats.free,
  );
  const roster = await screen.classes.roster({ id: classId, situations: ["CURRENT"] });
  const rows = await load("matriculas", { id: classId, situations: ["CURRENT"] });
  assert.deepEqual(
    rows.rows.map((r) => r.aluno_id),
    roster.rows.map((r) => r.studentId),
  );
  assert.equal(rows.rows.length, 1);
  const masked = new Pseudonyms({ today: "2084-04-12", shareTraffic: false }).maskPayload(rows);
  assert.ok(!JSON.stringify(masked).includes(TEST_PREFIX));
  assert.ok(!JSON.stringify(masked).includes(classId));
});
void it("matches the teacher directory, weekly agenda and academic calendar", async () => {
  const people = await screen.teachers.directory({});
  assert.equal((await load("professores")).rows.length, people.total);
  const agenda = await screen.teachers.agenda({ id: TEACHER.id });
  assert.deepEqual(
    (await load("agenda_professor", { id: TEACHER.id })).rows.map((row) => row.inicio),
    agenda.rows.map((row) => row.startTime),
  );
  const calendar = await screen.calendar.academic.year({ year: 2084 });
  assert.deepEqual(
    (await load("semestres", { year: 2084 })).rows.map((r) => r.semestre),
    calendar.periods.map((p) => p.name),
  );
  for (const role of ["ADMIN", "SYSTEM_ADMIN", "COORDINATOR", "SECRETARY"] as const) {
    const allowed = schoolReader({ staffUser: staff(role), now }, (read) =>
      withChatToolRead(db, read),
    );
    assert.equal((await allowed.load("turmas", { semesterIds: [semesterId] })).status, "ok");
  }
});
