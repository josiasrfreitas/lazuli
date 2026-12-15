import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { db } from "@lazuli/db";
import { HOME_PREVIEW_SIZE } from "../../src/dashboard/home-model.js";
import {
  ADMIN,
  OTHER_TEACHER,
  TEACHER,
  TEST_PREFIX,
  caller,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedClass,
  seedDashboardCatalog,
  seedSession,
  seedStudent,
  type DashboardCaller,
} from "../support/dashboard-test-support.js";

/*
 * `dashboard.pendingWork` previews four cases of each queue. The open group of the Pendências panel
 * reads the rest from these procedures, so each role must reach its whole queue through them.
 */

const NOW = new Date("2084-03-10T18:00:00Z");
const ROLES = ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"] as const;
const LEAVING = 5;
const PAGE = 12;

void beforeEach(async () => {
  await cleanDashboardDatabase();
  await ensureDashboardUsers();
});
void after(async () => {
  await cleanDashboardDatabase();
  await db.$disconnect();
});

type Role = (typeof ROLES)[number];
type Preview = Awaited<ReturnType<DashboardCaller["dashboard"]["pendingWork"]>>;

const as = (role: Role): DashboardCaller => caller({ ...ADMIN, role }, NOW);

async function previewOf(role: Role, key: Preview[number]["key"]): Promise<Preview[number]> {
  const groups = await as(role).dashboard.pendingWork();
  const group = groups.find((candidate) => candidate.key === key);
  assert.ok(group, `${role} ${key}`);
  return group;
}

/** Every page of a queue, as the open group reads it. */
async function everyCase(role: Role, kind: "planning"): Promise<{ id: string; href: string }[]> {
  const rows: { id: string; href: string }[] = [];
  let total = 1;
  for (let page = 1; (page - 1) * PAGE < total; page++) {
    const result = await as(role).dashboard.pending({ kind, page });
    total = result.total;
    rows.push(
      ...result.items.flatMap(({ id, action }) =>
        action.kind === "link" ? [{ id, href: action.href }] : [],
      ),
    );
  }
  return rows;
}

void it("pages every leaving teacher without a successor to each administrative role", async () => {
  const catalog = await seedDashboardCatalog();
  const teacherIds: string[] = [];
  try {
    for (let index = 0; index < LEAVING; index++) {
      const { id } = await db.user.create({
        data: {
          email: `gre64-leaving-${index}@example.com`,
          name: `${TEST_PREFIX}Saída ${index}`,
          role: "TEACHER",
          isEnabled: true,
          teacherProfile: { create: { departureDate: new Date(`2084-03-${20 + index}`) } },
        },
        select: { id: true },
      });
      teacherIds.push(id);
      await seedClass({ code: `Leaving ${index}`, teacherId: id, ...catalog });
    }
    for (const role of ROLES) {
      const own = as(role);
      const preview = await previewOf(role, "coverage");
      assert.equal(preview.items.length, HOME_PREVIEW_SIZE, role);
      assert.ok(preview.hasMore, role);
      const { total, items } = await own.dashboard.pending({ kind: "coverage", page: 1 });
      assert.equal(total, preview.count, role);
      assert.deepEqual(
        items.flatMap(({ action }) => (action.kind === "link" ? [action.href] : [])),
        teacherIds.map((id) => `/turmas?professor=${id}&estado=ACTIVE`),
        role,
      );
    }
  } finally {
    await db.class.deleteMany({ where: { teacherId: { in: teacherIds } } });
    await db.teacherProfile.deleteMany({ where: { userId: { in: teacherIds } } });
    await db.user.deleteMany({ where: { id: { in: teacherIds } } });
  }
});

void it("lists a stage without a program after the classes to review, leading to the stages", async () => {
  const catalog = await seedDashboardCatalog();
  const { stageId } = catalog;
  const classIds: string[] = [];
  try {
    for (let index = 0; index <= HOME_PREVIEW_SIZE; index++)
      classIds.push(
        await seedClass({ code: `Planning ${index}`, teacherId: TEACHER.id, ...catalog }),
      );
    const [bare, ...planned] = classIds;
    assert.ok(bare);
    for (const classId of planned)
      await db.stagePlan.create({
        data: {
          classId,
          stageId,
          plannedStartOn: new Date("2084-02-01"),
          plannedEndOn: new Date("2084-06-30"),
          createdById: ADMIN.id,
          items: {
            create: {
              plannedOn: new Date("2084-07-15"),
              kind: "CONTENT",
              title: "Fora do período",
            },
          },
        },
      });
    const startDate = new Date("2084-02-01");
    await db.enrollment.create({
      data: {
        studentId: await seedStudent({ suffix: "Planning", createdAt: NOW }),
        classId: bare,
        entryDate: startDate,
        progressRecords: { create: { stageId, startDate } },
      },
    });
    for (const role of ROLES) {
      const rows = await everyCase(role, "planning");
      const stage = rows.findIndex(({ id }) => id.startsWith(`${stageId}:`));
      assert.ok(stage >= HOME_PREVIEW_SIZE, role);
      assert.equal(rows[stage]?.href, "/estagios", role);
      for (const classId of planned)
        assert.ok(
          rows.slice(0, stage).some(({ id }) => id === classId),
          role,
        );
    }
  } finally {
    await db.stagePlanItem.deleteMany({ where: { plan: { classId: { in: classIds } } } });
    await db.stagePlan.deleteMany({ where: { classId: { in: classIds } } });
    await db.pedagogicalProgress.deleteMany({
      where: { enrollment: { classId: { in: classIds } } },
    });
    await db.enrollment.deleteMany({ where: { classId: { in: classIds } } });
  }
});

void it("pages a fifth lesson of another teacher only to who sees lessons per teacher", async () => {
  const catalog = await seedDashboardCatalog();
  const first = await seedClass({ code: "Lessons A", teacherId: TEACHER.id, ...catalog });
  const second = await seedClass({ code: "Lessons B", teacherId: OTHER_TEACHER.id, ...catalog });
  for (const day of ["01", "02", "03", "04"])
    await seedSession({ classId: first, date: `2084-03-${day}` });
  await seedSession({ classId: second, date: "2084-03-05" });
  for (const role of ["SYSTEM_ADMIN", "ADMIN"] as const) {
    const own = as(role);
    const preview = await previewOf(role, "lessons");
    assert.ok(preview.hasMore, role);
    const classes = new Set<string>();
    let total = 0;
    for (const teacher of await own.dashboard.pendingLessonSummaries()) {
      const { teacherId } = teacher;
      for (let page = 1; (page - 1) * PAGE < teacher.total; page++) {
        const input = { teacherId, page, pageSize: PAGE };
        const { lessons } = await own.dashboard.pendingLessonPage(input);
        total += lessons.length;
        for (const lesson of lessons) classes.add(lesson.classId);
      }
    }
    assert.equal(total, preview.count, role);
    assert.deepEqual(
      [first, second].map((id) => classes.has(id)),
      [true, true],
      `${role} ${total}`,
    );
  }
  for (const role of ["COORDINATOR", "SECRETARY"] as const) {
    await assert.rejects(as(role).dashboard.pendingLessonSummaries(), { code: "FORBIDDEN" });
    await assert.rejects(
      as(role).dashboard.pendingLessonPage({
        teacherId: OTHER_TEACHER.id,
        page: 1,
        pageSize: PAGE,
      }),
      { code: "FORBIDDEN" },
    );
  }
});

void it("opens to each role exactly the queues its preview brings", async () => {
  for (const role of ROLES) {
    const own = as(role);
    const groups = await own.dashboard.pendingWork();
    const keys = new Set<string>(groups.map(({ key }) => key));
    for (const kind of ["contracts", "renewals", "materials"] as const) {
      const read = own.dashboard.pending({ kind, page: 1 });
      await (keys.has(kind)
        ? read
        : assert.rejects(read, { code: "FORBIDDEN" }, `${role} ${kind}`));
    }
    for (const kind of ["coverage", "planning", "occurrences", "documents"] as const) {
      assert.ok(keys.has(kind), `${role} ${kind}`);
      await own.dashboard.pending({ kind, page: 1 });
    }
    if (keys.has("overdue")) await own.dashboard.overdueContracts();
  }
});
