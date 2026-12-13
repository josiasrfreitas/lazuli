import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createCaller } from "@lazuli/api";
import { db } from "@lazuli/db";

import {
  ADMIN,
  ANA_PRESENT_COUNT,
  BRUNO_PRESENT_COUNT,
  CLASS_A_CODE,
  CLASS_A_SCHEDULE_LABEL,
  CLASS_B_CODE,
  CLASS_B_SCHEDULE_LABEL,
  HELD_SESSIONS,
  OVERDUE_CENTS,
  PREFIX,
  STUDENT_SEEDS,
  TEACHER_A_NAME,
  TEACHER_B_NAME,
  NOW,
  caller,
  cleanStudentsListFixture,
  contextFor,
  fullNameOf,
  seedStudentsListFixture,
} from "../support/students-list-test-support.js";

const FIXTURE_TOTAL = 13;
const FIXTURE_ACTIVE = 10;
const FIXTURE_INACTIVE = 3;
const PAGE_COUNT = 2;
const EXPANDED_PAGE_SIZE = 25;
const LAST_PAGE = 2;
const LAST_PAGE_ROWS = 3;
const SMALL_PAGE_SIZE = 10;
const ANA_PERCENT = ANA_PRESENT_COUNT / HELD_SESSIONS;
const BRUNO_PERCENT = BRUNO_PRESENT_COUNT / HELD_SESSIONS;
const BEFORE_EIGHTEENTH_BIRTHDAY_IN_SP = new Date("2044-04-15T02:59:59.999Z");
const START_OF_EIGHTEENTH_BIRTHDAY_IN_SP = new Date("2044-04-15T03:00:00.000Z");

const DAY_MS = 86_400_000;
const ANA = "Ana Attend";
const BRUNO = "Bruno Low";
const CARLA = "Carla NoData";
const DAVI = "Davi NoClass";
const ELISA = "Elisa Overdue";
const FELIPE = "Felipe Settled";
const ZOE = "Zoe Birthday";

void describe("students.list", { concurrency: 1 }, () => {
  void before(async () => {
    await db.$connect();
    await cleanStudentsListFixture();
    await seedStudentsListFixture();
  });
  void after(async () => {
    await cleanStudentsListFixture();
    await db.$disconnect();
  });

  registerCountsAndPaginationTest();
  registerCountScopesTest();
  registerPendingFiltersTest();
  registerPendingMatchTest();
  registerPendingFactsTest();
  registerNextClassTest();
  registerEndedEnrollmentTest();
  registerHomePendingTest();
  registerStatusFilterTest();
  registerSearchTest();
  registerAttendanceTest();
  registerFinanceTest();
  registerAgeBoundaryTest();
  registerCombinedFiltersTest();
});

function registerHomePendingTest(): void {
  void it("combines pending attachments with score alerts and preserves the filtered total", async () => {
    const result = await caller().students.list({
      search: PREFIX,
      pending: ["documents", "health"],
    });
    assert.equal(result.total, FIXTURE_ACTIVE);
    assert.equal(result.rows.length, FIXTURE_ACTIVE);
    assert.ok(result.rows.every((row) => row.status === "ACTIVE"));
    const scoreOnly = await caller().students.list({ search: PREFIX, pending: ["health"] });
    assert.equal(scoreOnly.total, 0);
  });
}

function registerPendingFiltersTest(): void {
  void it("filters active students by the registration issue before counting", async () => {
    const unassigned = await caller().students.list({ search: PREFIX, pending: ["class"] });
    const expected = STUDENT_SEEDS.filter((seed) => seed.status === "ACTIVE" && !seed.classKey);
    assert.deepEqual(
      unassigned.rows.map((row) => row.fullName),
      expected.map((seed) => fullNameOf(seed.suffix)),
    );
    assert.equal(unassigned.total, expected.length);
    const enrolled = await caller().students.list({
      search: fullNameOf(ANA),
      pending: ["contract"],
    });
    assert.deepEqual(
      enrolled.rows.map((row) => row.fullName),
      [fullNameOf(ANA)],
    );
    assert.equal(enrolled.rows[0]?.registrationPending, true);
  });
}

function registerPendingMatchTest(): void {
  void it("requires every selected pending in 'all' and any of them by default", async () => {
    const classless = STUDENT_SEEDS.filter((seed) => seed.status === "ACTIVE" && !seed.classKey);
    // Every active fixture student lacks registration documents; none has a score alert.
    const anyDocuments = await caller().students.list({
      search: PREFIX,
      pending: ["class", "documents"],
    });
    const allDocuments = await caller().students.list({
      search: PREFIX,
      pending: ["class", "documents"],
      pendingMatch: "all",
    });
    const anyHealth = await caller().students.list({
      search: PREFIX,
      pending: ["class", "health"],
      pendingMatch: "any",
    });
    const allHealth = await caller().students.list({
      search: PREFIX,
      pending: ["class", "health"],
      pendingMatch: "all",
    });

    assert.equal(anyDocuments.total, FIXTURE_ACTIVE);
    assert.deepEqual(
      allDocuments.rows.map((row) => row.fullName),
      classless.map((seed) => fullNameOf(seed.suffix)),
    );
    assert.equal(allDocuments.total, classless.length);
    assert.equal(anyHealth.total, classless.length);
    assert.equal(allHealth.total, 0);
  });
}

type ListedRow = Awaited<ReturnType<ReturnType<typeof caller>["students"]["list"]>>["rows"][number];

function factsOf(rows: ListedRow[], suffix: string): NonNullable<ListedRow["pendingFacts"]> {
  const row = rows.find((candidate) => candidate.fullName === fullNameOf(suffix));
  assert.ok(row?.pendingFacts, `expected pending facts for ${suffix}`);
  return row.pendingFacts;
}

/** Business-date waiting days, derived independently from the stored registration instant. */
async function expectedRegistration(suffix: string): Promise<{
  registeredOn: string;
  waitingDays: number;
}> {
  const stored = await db.student.findFirstOrThrow({
    where: { fullName: fullNameOf(suffix) },
    select: { createdAt: true },
  });
  const registeredOn = stored.createdAt.toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  const waitingDays = Math.round((Date.parse("2044-04-15") - Date.parse(registeredOn)) / DAY_MS);
  return { registeredOn, waitingDays };
}

function registerPendingFactsTest(): void {
  void it("returns facts only for the selected pendings the student actually has", async () => {
    const result = await caller().students.list({
      search: PREFIX,
      pending: ["class", "documents"],
    });
    const davi = factsOf(result.rows, DAVI);
    const ana = factsOf(result.rows, ANA);

    assert.deepEqual(davi.class, await expectedRegistration(DAVI));
    // A minor also owes the guardian's document; an adult does not.
    assert.equal(davi.documents?.missing.includes("guardian"), true);
    assert.deepEqual(Object.keys(ana), ["documents"]);
    assert.equal(ana.documents?.missing.includes("guardian"), false);

    const unfiltered = await caller().students.list({ search: fullNameOf(DAVI) });
    assert.equal(unfiltered.rows[0]?.pendingFacts, undefined);
  });
}

async function studentIdOf(suffix: string): Promise<string> {
  const row = await db.student.findFirstOrThrow({
    where: { fullName: fullNameOf(suffix) },
    select: { id: true },
  });
  return row.id;
}

function registerNextClassTest(): void {
  void it("separates next-period placements without a class from entries to confirm", async () => {
    const stage = await db.stage.findFirstOrThrow({ where: { name: `${PREFIX}Stage` } });
    const period = await db.period.create({
      data: {
        name: `${PREFIX}2044.2`,
        startDate: new Date("2044-07-01T00:00:00.000Z"),
        endDate: new Date("2044-12-20T00:00:00.000Z"),
      },
    });
    const plan = await db.semesterClassPlan.create({
      data: {
        semesterId: period.id,
        name: `${PREFIX}Next class`,
        scheduleType: "REGULAR",
        format: "IN_PERSON",
        sharedStageId: stage.id,
        slots: [],
        recordedById: ADMIN.id,
      },
    });
    const placement = async (studentId: string, planId: string | null): Promise<void> => {
      await db.semesterPlacement.create({
        data: {
          semesterId: period.id,
          studentId,
          planId,
          mode: "ADVANCE",
          recordedById: ADMIN.id,
          createdAt: new Date("2044-04-05T12:00:00.000Z"),
        },
      });
    };
    try {
      await placement(await studentIdOf(DAVI), null);
      await placement(await studentIdOf(ANA), plan.id);
      const withoutClass = await caller().students.list({ search: PREFIX, pending: ["nextClass"] });
      const toConfirm = await caller().students.list({ search: PREFIX, pending: ["semester"] });

      assert.deepEqual(
        withoutClass.rows.map((row) => row.fullName),
        [fullNameOf(DAVI)],
      );
      assert.deepEqual(factsOf(withoutClass.rows, DAVI).nextClass, {
        semesterName: `${PREFIX}2044.2`,
        semesterStartOn: "2044-07-01",
        mode: "ADVANCE",
        stageName: null,
        recordedOn: "2044-04-05",
        waitingDays: 10,
      });
      assert.deepEqual(
        toConfirm.rows.map((row) => row.fullName),
        [fullNameOf(ANA)],
      );
    } finally {
      await db.semesterPlacement.deleteMany({ where: { semesterId: period.id } });
      await db.semesterClassPlan.delete({ where: { id: plan.id } });
      await db.period.delete({ where: { id: period.id } });
    }
  });
}

function registerEndedEnrollmentTest(): void {
  void it("includes students after their semester ends and combines class and contract issues", async () => {
    const ended = await caller(new Date("2044-07-01T12:00:00Z")).students.list({
      search: fullNameOf(ANA),
      pending: ["class"],
    });
    assert.equal(ended.total, 1);
    const combined = await caller().students.list({
      search: PREFIX,
      pending: ["class", "contract"],
    });
    assert.equal(combined.total, FIXTURE_ACTIVE);
  });
}

function registerCombinedFiltersTest(): void {
  void it("combines situation, class and teacher before total and pagination", async () => {
    const classA = await db.class.findFirstOrThrow({
      where: { internalCode: CLASS_A_CODE },
      select: { id: true, teacherId: true },
    });
    const result = await caller().students.list({
      search: PREFIX,
      situations: ["active"],
      classIds: [classA.id],
      teacherIds: [classA.teacherId],
    });

    assert.deepEqual(
      result.rows.map((row) => row.fullName),
      [fullNameOf(ANA), fullNameOf(BRUNO)],
    );
    assert.equal(result.total, 2);
    assert.equal(result.pageCount, 1);

    const classB = await db.class.findFirstOrThrow({
      where: { internalCode: CLASS_B_CODE },
      select: { teacherId: true },
    });
    const mismatched = await caller().students.list({
      search: PREFIX,
      classIds: [classA.id],
      teacherIds: [classB.teacherId],
    });
    assert.equal(mismatched.total, 0);
    assert.deepEqual(mismatched.rows, []);
  });

  void it("uses São Paulo civil dates for the registration period", async () => {
    await db.student.updateMany({
      where: { fullName: fullNameOf(ANA) },
      data: { createdAt: new Date("2026-03-01T02:59:59.999Z") },
    });
    await db.student.updateMany({
      where: { fullName: fullNameOf(BRUNO) },
      data: { createdAt: new Date("2026-03-01T03:00:00.000Z") },
    });
    const result = await caller().students.list({
      search: PREFIX,
      registeredFrom: "2026-03-01",
      registeredTo: "2026-03-01",
    });

    assert.ok(result.rows.some((row) => row.fullName === fullNameOf(BRUNO)));
    assert.ok(result.rows.every((row) => row.fullName !== fullNameOf(ANA)));
  });
}

function registerCountScopesTest(): void {
  void it("keeps global headers, searched tabs and fully filtered pagination in their own scopes", async () => {
    const outside = await db.student.create({
      data: { fullName: "Outside list count search", status: "ACTIVE" },
    });
    const deleted = await db.student.create({
      data: {
        fullName: `${PREFIX}Deleted from counters`,
        status: "ACTIVE",
        deletedAt: new Date(),
      },
    });
    try {
      const unfiltered = await caller().students.list({ pageSize: 50 });
      assert.equal(unfiltered.totalStudents, 14);
      assert.equal(unfiltered.total, 14);
      assert.deepEqual(unfiltered.counts, { all: 14, active: 11, inactive: 3, intake: 0 });
      const searched = await caller().students.list({ search: PREFIX });
      assert.equal(searched.totalStudents, 14);
      assert.equal(searched.total, 13);
      assert.deepEqual(searched.counts, { all: 13, active: 10, inactive: 3, intake: 0 });
      const overridden = await caller().students.list({
        search: PREFIX,
        status: "active",
        situations: ["inactive"],
      });
      assert.equal(overridden.totalStudents, 14);
      assert.equal(overridden.total, 1);
      assert.deepEqual(overridden.counts, searched.counts);
      assert.deepEqual(
        overridden.rows.map((row) => row.status),
        ["INACTIVE"],
      );
      const empty = await caller().students.list({ search: PREFIX, registeredFrom: "2060-01-01" });
      assert.equal(empty.total, 0);
      assert.equal(empty.pageCount, 1);
      assert.deepEqual(empty.rows, []);
      assert.equal(empty.totalStudents, 14);
      assert.deepEqual(empty.counts, searched.counts);
      const noSearchMatches = await caller().students.list({
        search: "nothing-in-the-fixture-matches-this",
      });
      assert.equal(noSearchMatches.total, 0);
      assert.equal(noSearchMatches.totalStudents, 14);
      assert.deepEqual(noSearchMatches.counts, { all: 0, active: 0, inactive: 0, intake: 0 });
    } finally {
      await db.student.deleteMany({ where: { id: { in: [outside.id, deleted.id] } } });
    }
  });
}

function registerCountsAndPaginationTest(): void {
  void it("counts every tab under the current search and paginates by name", async () => {
    const firstPage = await caller().students.list({ search: PREFIX, pageSize: SMALL_PAGE_SIZE });

    assert.deepEqual(firstPage.counts, {
      all: FIXTURE_TOTAL,
      active: FIXTURE_ACTIVE,
      inactive: FIXTURE_INACTIVE,
      intake: 0,
    });
    assert.equal(firstPage.pageCount, PAGE_COUNT);
    assert.equal(firstPage.pageSize, SMALL_PAGE_SIZE);
    assert.equal(firstPage.total, FIXTURE_TOTAL);
    assert.deepEqual(
      firstPage.rows.map((row) => row.fullName),
      STUDENT_SEEDS.slice(0, firstPage.rows.length).map((seed) => fullNameOf(seed.suffix)),
    );
    assert.ok(firstPage.totalStudents >= FIXTURE_TOTAL);
    assert.ok(firstPage.activeClasses >= PAGE_COUNT);

    const lastPage = await caller().students.list({
      search: PREFIX,
      page: LAST_PAGE,
      pageSize: SMALL_PAGE_SIZE,
    });

    assert.equal(lastPage.page, LAST_PAGE);
    assert.equal(lastPage.rows.length, LAST_PAGE_ROWS);
    assert.deepEqual(
      lastPage.rows.map((row) => row.fullName),
      [fullNameOf("Karina Extra"), fullNameOf("Lucas Extra"), fullNameOf(ZOE)],
    );

    const expandedPage = await caller().students.list({
      search: PREFIX,
      pageSize: EXPANDED_PAGE_SIZE,
    });

    assert.equal(expandedPage.pageCount, 1);
    assert.equal(expandedPage.pageSize, EXPANDED_PAGE_SIZE);
    assert.equal(expandedPage.rows.length, FIXTURE_TOTAL);
  });
}

function registerStatusFilterTest(): void {
  void it("groups INACTIVE, SUSPENDED and DROPPED under the inactive tab", async () => {
    const inactive = await caller().students.list({ search: PREFIX, status: "inactive" });
    const active = await caller().students.list({ search: PREFIX, status: "active" });

    assert.deepEqual(
      inactive.rows.map((row) => row.status),
      ["SUSPENDED", "DROPPED", "INACTIVE"],
    );
    assert.equal(inactive.pageCount, 1);
    assert.equal(active.rows.length, active.counts.active);
    assert.ok(active.rows.every((row) => row.status === "ACTIVE"));
  });
}

function registerSearchTest(): void {
  void it("searches by student name, class code and teacher name", async () => {
    const results = await Promise.all(
      [CARLA, CLASS_B_CODE, TEACHER_B_NAME].map((search) => caller().students.list({ search })),
    );

    for (const result of results) {
      assert.deepEqual(
        result.rows.map((row) => row.fullName),
        [fullNameOf(CARLA)],
      );
    }

    const byOtherTeacher = await caller().students.list({ search: TEACHER_A_NAME });

    assert.deepEqual(
      byOtherTeacher.rows.map((row) => row.fullName),
      [fullNameOf(ANA), fullNameOf(BRUNO)],
    );
  });
}

function registerAttendanceTest(): void {
  void it("derives the semester attendance percent and the below-minimum flag", async () => {
    const { rows } = await caller().students.list({ search: PREFIX });
    const ana = rowFor(rows, ANA);
    const carla = rowFor(rows, CARLA);
    const davi = rowFor(rows, DAVI);

    assert.deepEqual(ana.attendance, { percent: ANA_PERCENT, flagged: false });
    assert.deepEqual(rowFor(rows, BRUNO).attendance, { percent: BRUNO_PERCENT, flagged: true });
    assert.deepEqual(carla.attendance, { percent: null, flagged: false });
    assert.deepEqual(davi.attendance, { percent: null, flagged: false });

    assert.equal(ana.enrollment?.classCode, `${CLASS_A_CODE} portal`);
    assert.equal(ana.enrollment?.scheduleLabel, CLASS_A_SCHEDULE_LABEL);
    assert.equal(ana.enrollment?.teacherName, TEACHER_A_NAME);
    assert.equal(carla.enrollment?.scheduleLabel, CLASS_B_SCHEDULE_LABEL);
    assert.equal(davi.enrollment, null);
    assert.equal(davi.isMinor, true);
    assert.equal(ana.isMinor, false);
  });
}

function asRole(role: "COORDINATOR" | "SECRETARY"): ReturnType<typeof createCaller> {
  return createCaller({ ...contextFor(NOW), staffUser: { ...ADMIN, role } });
}

function registerFinanceTest(): void {
  void it("reports the open overdue balance, settled orders and missing orders", async () => {
    const { rows } = await caller().students.list({ search: PREFIX });

    assert.deepEqual(rowFor(rows, ELISA).finance, {
      kind: "overdue",
      overdueCents: OVERDUE_CENTS,
    });
    assert.deepEqual(rowFor(rows, FELIPE).finance, { kind: "upToDate" });
    assert.deepEqual(rowFor(rows, ANA).finance, { kind: "none" });
  });

  void it("withholds every finance fact from a profile without contracts and receivables", async () => {
    const coordinator = await asRole("COORDINATOR").students.list({ search: PREFIX });
    const secretary = await asRole("SECRETARY").students.list({ search: PREFIX });
    const preview = await asRole("SECRETARY").students.preview({
      id: rowFor(secretary.rows, ELISA).id,
    });

    assert.deepEqual(rowFor(coordinator.rows, ELISA).finance, {
      kind: "overdue",
      overdueCents: OVERDUE_CENTS,
    });
    assert.deepEqual(
      [ELISA, FELIPE, ANA].map((name) => rowFor(secretary.rows, name).finance),
      [{ kind: "withheld" }, { kind: "withheld" }, { kind: "withheld" }],
    );
    assert.deepEqual(preview.finance, { kind: "withheld" });
    assert.equal(preview.isScholarshipStudent, undefined);
    const id = rowFor(secretary.rows, ANA).id;
    assert.equal(rowFor(secretary.rows, ANA).registrationPending, false);
    assert.equal(rowFor(secretary.rows, ANA).isScholarshipStudent, undefined);
    const restricted = asRole("SECRETARY").students;
    const profile = await restricted.byId({ id });
    assert.equal(profile.isScholarshipStudent, undefined);
    const pending = await restricted.pendingActions({ id });
    assert.equal(pending.contract, null);
    assert.equal(
      pending.items.some((item) => item.type === "CONTRACT"),
      false,
    );
    // The rest of the row is the same one an administrator sees.
    assert.equal(secretary.total, coordinator.total);
    assert.equal(rowFor(secretary.rows, ANA).enrollment?.classCode, `${CLASS_A_CODE} portal`);
  });
}

function registerAgeBoundaryTest(): void {
  void it("uses the explicit query date when isMinor flips at the Sao Paulo 18th birthday", async () => {
    const beforeBirthday = await caller(BEFORE_EIGHTEENTH_BIRTHDAY_IN_SP).students.list({
      search: fullNameOf(ZOE),
    });
    const onBirthday = await caller(START_OF_EIGHTEENTH_BIRTHDAY_IN_SP).students.list({
      search: fullNameOf(ZOE),
    });
    const beforeRow = rowFor(beforeBirthday.rows, ZOE);
    const onBirthdayRow = rowFor(onBirthday.rows, ZOE);
    const beforePreview = await caller(BEFORE_EIGHTEENTH_BIRTHDAY_IN_SP).students.preview({
      id: beforeRow.id,
    });
    const onBirthdayPreview = await caller(START_OF_EIGHTEENTH_BIRTHDAY_IN_SP).students.preview({
      id: beforeRow.id,
    });

    assert.equal(beforeRow.isMinor, true);
    assert.equal(onBirthdayRow.isMinor, false);
    assert.equal(beforePreview.isMinor, true);
    assert.equal(onBirthdayPreview.isMinor, false);
  });
}

function rowFor<TRow extends { fullName: string }>(rows: TRow[], suffix: string): TRow {
  const row = rows.find((candidate) => candidate.fullName === fullNameOf(suffix));

  if (row === undefined) {
    throw new Error(`Expected "${suffix}" in the listing.`);
  }

  return row;
}
