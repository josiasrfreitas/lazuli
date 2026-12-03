import assert from "node:assert/strict";
import { it } from "node:test";

import { SemesterBucketError } from "@lazuli/domain";

import { generateClassSessions, planClassSessionRows } from "../src/index.js";
import { sessionGenerationStartDay } from "../src/sessions/env.js";

const CLASS_ID = "00000000-0000-0000-0000-000000000065";
const SLOT_ID = "00000000-0000-0000-0000-000000000165";
const SEMESTER_ID = "00000000-0000-0000-0000-000000000265";
const DATE_ONLY_LENGTH = 10;

void it("plans full-semester rows per matching weekday and skips closed days", () => {
  const rows = planClassSessionRows({
    classes: [
      {
        id: CLASS_ID,
        startDate: null,
        semester: semesterWindow(),
        scheduleSlots: [
          {
            id: SLOT_ID,
            weekday: "TUESDAY",
            startTime: new Date("1970-01-01T14:00:00.000Z"),
            endTime: new Date("1970-01-01T16:00:00.000Z"),
          },
        ],
      },
    ],
    closedDates: new Set(["2026-03-10"]),
    semesters: [semesterWindow()],
  });

  assert.deepEqual(
    rows.map((row) => row.date.toISOString().slice(0, DATE_ONLY_LENGTH)),
    ["2026-03-03", "2026-03-17"],
  );
});

void it("starts planning on the class start date, including that day", () => {
  const rows = planClassSessionRows({
    classes: [
      {
        id: CLASS_ID,
        startDate: new Date("2026-03-10T00:00:00.000Z"),
        semester: semesterWindow(),
        scheduleSlots: [
          {
            id: SLOT_ID,
            weekday: "TUESDAY",
            startTime: new Date("1970-01-01T14:00:00.000Z"),
            endTime: new Date("1970-01-01T16:00:00.000Z"),
          },
        ],
      },
    ],
    closedDates: new Set(),
    semesters: [semesterWindow()],
  });
  assert.deepEqual(
    rows.map((row) => row.date.toISOString().slice(0, 10)),
    ["2026-03-10", "2026-03-17"],
  );
});

void it("raises setup errors when a generated date has no semester bucket", () => {
  assert.throws(
    () =>
      planClassSessionRows({
        classes: [classWithNoSlots()],
        closedDates: new Set(),
        semesters: [],
      }),
    SemesterBucketError,
  );
});

void it("raises setup errors when a generated date has multiple semester buckets", () => {
  assert.throws(
    () =>
      planClassSessionRows({
        classes: [classWithNoSlots()],
        closedDates: new Set(),
        semesters: [
          semesterWindow(),
          {
            id: "00000000-0000-0000-0000-000000000365",
            name: "2026 overlap",
            startDate: new Date("2026-03-01T00:00:00.000Z"),
            endDate: new Date("2026-03-31T00:00:00.000Z"),
          },
        ],
      }),
    SemesterBucketError,
  );
});

void it("returns zero counts when matching classes have no session rows", async () => {
  let createManyCalls = 0;
  const semester = semesterWindow();
  const database: Parameters<typeof generateClassSessions>[0]["database"] = {
    class: {
      findMany: () =>
        Promise.resolve([{ id: CLASS_ID, startDate: null, semester, scheduleSlots: [] }]),
    },
    period: { findMany: () => Promise.resolve([semester]) },
    schoolClosedDay: { findMany: () => Promise.resolve([]) },
    classSession: {
      createMany: () => {
        createManyCalls += 1;
        return Promise.resolve({ count: 1 });
      },
    },
  };

  const result = await generateClassSessions({
    database,
    payload: { semesterId: SEMESTER_ID },
  });

  assert.deepEqual(result, {
    classesMatched: 1,
    sessionsCreated: 0,
    sessionsPlanned: 0,
  });
  assert.equal(createManyCalls, 0);
});

void it("keeps an early class start inside its assigned semester", () => {
  const rows = planClassSessionRows({
    classes: [
      {
        id: CLASS_ID,
        startDate: new Date("2026-02-01T00:00:00.000Z"),
        semester: semesterWindow(),
        scheduleSlots: [
          {
            id: SLOT_ID,
            weekday: "TUESDAY",
            startTime: new Date("1970-01-01T14:00:00.000Z"),
            endTime: new Date("1970-01-01T16:00:00.000Z"),
          },
        ],
      },
    ],
    closedDates: new Set(),
    semesters: [
      semesterWindow(),
      {
        id: "00000000-0000-0000-0000-000000000465",
        name: "Earlier period",
        startDate: new Date("2026-02-01T00:00:00.000Z"),
        endDate: new Date("2026-02-28T00:00:00.000Z"),
      },
    ],
  });
  assert.deepEqual(
    rows.map((row) => row.date.toISOString().slice(0, 10)),
    ["2026-03-03", "2026-03-10", "2026-03-17"],
  );
});

function captureGeneratedDates(): {
  database: Parameters<typeof generateClassSessions>[0]["database"];
  dates: () => string[];
} {
  const semester = semesterWindow();
  let createdDates: string[] = [];
  const database: Parameters<typeof generateClassSessions>[0]["database"] = {
    class: {
      findMany: () =>
        Promise.resolve([
          {
            id: CLASS_ID,
            startDate: null,
            semester,
            scheduleSlots: [
              {
                id: SLOT_ID,
                weekday: "TUESDAY",
                startTime: new Date("1970-01-01T14:00:00.000Z"),
                endTime: new Date("1970-01-01T16:00:00.000Z"),
              },
            ],
          },
        ]),
    },
    period: { findMany: () => Promise.resolve([semester]) },
    schoolClosedDay: { findMany: () => Promise.resolve([]) },
    classSession: {
      createMany: ({ data }: { data: { date: Date }[] }) => {
        createdDates = data.map((row) => row.date.toISOString().slice(0, 10));
        return Promise.resolve({ count: data.length });
      },
    },
  };
  return { database, dates: () => createdDates };
}

void it("generates from the current São Paulo day including lessons earlier that day", async (context) => {
  // March 11 in UTC is still March 10 at 23:30 in São Paulo.
  context.mock.timers.enable({ apis: ["Date"], now: new Date("2026-03-11T02:30:00Z") });
  const { database, dates } = captureGeneratedDates();
  await generateClassSessions({ database, payload: { classId: CLASS_ID } });
  assert.deepEqual(dates(), ["2026-03-10", "2026-03-17"]);
});

void it("honors a later configured floor, advances a stale floor and rejects invalid dates", () => {
  const now = new Date("2026-03-11T02:30:00Z");
  assert.equal(
    sessionGenerationStartDay(now, "2026-03-15").toISOString().slice(0, 10),
    "2026-03-15",
  );
  assert.equal(
    sessionGenerationStartDay(now, "2026-03-01").toISOString().slice(0, 10),
    "2026-03-10",
  );
  assert.throws(() => sessionGenerationStartDay(now, "2026-02-30"), /Data inválida/);
});

void it("reconciliation generates only unstarted lessons inside the affected dates", async () => {
  const { database, dates } = captureGeneratedDates();
  const result = await generateClassSessions({
    database,
    payload: { semesterId: SEMESTER_ID },
    // The March 3 lesson has started at 14:00 in São Paulo, even though it has not ended.
    notBefore: new Date("2026-03-03T17:30:00.000Z"),
    dateWindow: {
      from: new Date("2026-03-01T00:00:00.000Z"),
      through: new Date("2026-03-10T00:00:00.000Z"),
    },
  });
  assert.deepEqual(dates(), ["2026-03-10"]);
  assert.deepEqual(result, { classesMatched: 1, sessionsCreated: 1, sessionsPlanned: 1 });
});

function classWithNoSlots(): {
  id: string;
  startDate: Date | null;
  semester: ReturnType<typeof semesterWindow>;
  scheduleSlots: [];
} {
  return {
    id: CLASS_ID,
    startDate: null,
    semester: semesterWindow(),
    scheduleSlots: [],
  };
}

function semesterWindow(): {
  id: string;
  name: string;
  startDate: Date;
  endDate: Date;
} {
  return {
    id: SEMESTER_ID,
    name: "2026.1",
    startDate: new Date("2026-03-01T00:00:00.000Z"),
    endDate: new Date("2026-03-17T00:00:00.000Z"),
  };
}
