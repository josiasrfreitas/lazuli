import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { db } from "@lazuli/db";
import { atRisk } from "@lazuli/domain";
import { HOME_PREVIEW_SIZE } from "../../src/dashboard/home-model.js";
import {
  ADMIN,
  TEACHER,
  TEST_PREFIX,
  caller,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedClass,
  seedDashboardCatalog,
  seedSession,
  seedStudent,
} from "../support/dashboard-test-support.js";

const NOW = new Date("2084-03-10T18:00:00Z");
const common = [
  "health",
  "occurrences",
  "coverage",
  "planning",
  "appointments",
  "placement",
  "allocation",
  "students",
  "documents",
  "semester",
  "nextClass",
  "formation",
];
const contracts = ["contracts", "renewals", "materials"];
const all = [...common, ...contracts, "lessons", "overdue"];

void beforeEach(async () => {
  await cleanDashboardDatabase();
  await ensureDashboardUsers();
});
void after(async () => {
  await cleanDashboardDatabase();
  await db.$disconnect();
});

for (const [role, keys] of [
  ["SYSTEM_ADMIN", all],
  ["ADMIN", all],
  ["COORDINATOR", [...common, ...contracts]],
  ["SECRETARY", common],
] as const) {
  void it(`returns exactly the pending groups allowed for ${role}`, async () => {
    const groups = await caller({ ...ADMIN, role }, NOW).dashboard.pendingWork();
    assert.deepEqual(groups.map(({ key }) => key).toSorted(), keys.toSorted());
  });
}

void it("refuses pending work to TEACHER", async () => {
  await assert.rejects(caller(TEACHER, NOW).dashboard.activeStudentCount(), { code: "FORBIDDEN" });
  await assert.rejects(caller(TEACHER, NOW).dashboard.pendingWork(), { code: "FORBIDDEN" });
});

void it("keeps the coordinator response unchanged when a teacher misses a record", async () => {
  const catalog = await seedDashboardCatalog();
  const classId = await seedClass({ code: "Pending", teacherId: TEACHER.id, ...catalog });
  const coordinator = caller({ ...ADMIN, role: "COORDINATOR" }, NOW);
  const admin = caller(ADMIN, NOW);
  const before = await coordinator.dashboard.pendingWork();
  const previous = await admin.dashboard.pendingLessonSummaries();
  await seedSession({ classId, date: "2084-03-05" });
  const current = await admin.dashboard.pendingLessonSummaries();
  assert.equal(
    current.reduce((sum, row) => sum + row.total, 0),
    previous.reduce((sum, row) => sum + row.total, 0) + 1,
  );
  assert.deepEqual(await coordinator.dashboard.pendingWork(), before);
});

void it("matches ADMIN panel counts and bounds each preview", async () => {
  const admin = caller(ADMIN, NOW);
  const catalog = await seedDashboardCatalog();
  const classId = await seedClass({ code: "Parity", teacherId: TEACHER.id, ...catalog });
  await seedSession({ classId, date: "2084-03-05" });
  for (let index = 0; index <= HOME_PREVIEW_SIZE; index++) {
    await seedStudent({ suffix: `Parity ${index}`, createdAt: NOW });
  }
  const plan = await db.semesterClassPlan.create({
    data: {
      semesterId: catalog.semesterId,
      name: TEST_PREFIX + "Parity",
      scheduleType: "REGULAR",
      format: "IN_PERSON",
      sharedStageId: catalog.stageId,
      slots: [],
      recordedById: ADMIN.id,
    },
  });
  try {
    const home = await admin.dashboard.home();
    assert.equal(await admin.dashboard.activeStudentCount(), home.activeStudents);
    const teachers = await admin.dashboard.pendingLessonSummaries();
    const overdue = await admin.dashboard.overdueContracts();
    const board = await admin.semesterOrganization.detail({ semesterId: catalog.semesterId });
    const counts = new Map<string, number>(
      home.groups.map((group) => [group.kind, group.total + (group.historyTotal ?? 0)]),
    );
    counts.set(
      "lessons",
      teachers.reduce((sum, teacher) => sum + teacher.total, 0),
    );
    counts.set("overdue", overdue.length);
    counts.set("formation", board.plans.filter((row) => atRisk(board, row)).length);
    const groups = await admin.dashboard.pendingWork();
    assert.ok(groups.find((group) => group.key === "students")?.hasMore);
    assert.ok(
      groups.some(
        (group) => group.key === "formation" && group.items.some((item) => item.id === plan.id),
      ),
    );
    for (const group of groups) {
      assert.equal(group.count, counts.get(group.key), group.key);
      assert.ok(group.items.length <= HOME_PREVIEW_SIZE);
      assert.equal(group.hasMore, group.count > group.items.length);
    }
  } finally {
    await db.semesterClassPlan.delete({ where: { id: plan.id } });
  }
});
