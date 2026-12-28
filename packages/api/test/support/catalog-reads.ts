import type { CatalogReads } from "../../src/catalog/reads.js";

/** Canned procedure outputs keyed by dotted path, standing in for the read procedures. */
export type CannedReads = Record<string, (input: CannedInput) => CannedOutput>;
type CannedInput = { [key: string]: string | number | undefined } | undefined;
type CannedOutput = object;

export type RecordedCall = { path: string; input: CannedInput };

/**
 * A stand-in for the catalog's read caller that records every procedure path an item calls and
 * answers from `canned`. A path without a canned answer rejects, so nothing passes unnoticed.
 */
export function recordingReads(canned: CannedReads): {
  reads: CatalogReads;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const node = (path: string[]): CatalogReads =>
    new Proxy<CatalogReads>(function caller(): void {} as never, {
      get: (_target, segment) =>
        typeof segment === "string" ? node([...path, segment]) : undefined,
      apply: (...args: [CatalogReads, object, CannedInput[]]) => {
        const [input] = args[2];
        const dotted = path.join(".");
        calls.push({ path: dotted, input });
        const answer = canned[dotted];
        return answer === undefined
          ? Promise.reject(new Error(`no canned answer for ${dotted}`))
          : Promise.resolve(answer(input));
      },
    });
  return { reads: node([]), calls };
}

export const SEMESTERS = {
  today: "2026-12-13",
  periods: [
    {
      id: "00000000-0000-0000-0000-00000000d002",
      period: "2026.2",
      previous: "2026.1",
      start: "2026-08-01",
      end: "2026-12-20",
    },
    {
      id: "00000000-0000-0000-0000-00000000d001",
      period: "2026.1",
      previous: null,
      start: "2026-02-01",
      end: "2026-06-30",
    },
  ],
};

function statistic(
  value: number | null,
  covered: number,
): { value: number | null; covered: number } {
  return { value, covered };
}

export function indicatorGroups(group: string | number | undefined): object {
  const labels =
    group === "teacher" ? ["Professora Ana", "Professor Beto"] : ["Até 11 anos", "12 a 17 anos"];
  return {
    groups: [
      {
        id: "g1",
        label: labels[0],
        base: 12,
        score: statistic(81.25, 12),
        attendance: statistic(88.123, 11),
        grades: statistic(7.5, 10),
        occurrences: statistic(3, 4),
        components: [{ key: "attendance", weight: 40, value: 88.123 }],
      },
      {
        id: "g2",
        label: labels[1],
        base: 8,
        score: statistic(null, 0),
        attendance: statistic(null, 0),
        grades: statistic(null, 0),
        occurrences: statistic(null, 0),
        components: [],
      },
    ],
    weekly: [{ week: "2026-08-03", groupId: "g1", present: 7, marked: 9 }],
  };
}

export function analyticsFor(year: string | number | undefined): object {
  return {
    year,
    asOf: "2026-12-13",
    expectedCents: 12345,
    receivedCents: 9876,
    maturedCents: 11000,
    settledMaturedCents: 9501,
    overdueCents: 2222,
    overduePayers: 2,
    aging: [{ label: "1–30 dias", balanceCents: 2222, count: 3 }],
    methods: [{ label: "Pix", receivedCents: 9876, count: 4 }],
    months: Array.from({ length: 12 }, (_unused, index) => ({
      month: `${year}-${String(index + 1).padStart(2, "0")}`,
      expectedCents: 100_000 + index,
      receivedCents: 50_050 * (index % 2),
      balanceCents: 49_950,
    })),
  };
}

export const CANNED: CannedReads = {
  "dashboard.pedagogicalPeriods": () => SEMESTERS,
  "dashboard.pedagogicalIndicators": (input) => indicatorGroups(input?.group),
  "finance.analytics": (input) => analyticsFor(input?.year),
  "dashboard.pedagogicalDemand": () => ({
    rows: [{ label: "E1", waiting: 5, unspecified: 3, ppt: 1 }],
  }),
  "dashboard.weeklyAttendance": () => [
    { className: "T1", week: "2026-08-03", present: 8, marked: 11 },
  ],
  "dashboard.pedagogicalRetentionTeachers": () => [
    { id: "00000000-0000-0000-0000-000000640002", label: "Ana" },
  ],
  "dashboard.pedagogicalRetention": () => ({
    cutoff: "2026-12-13",
    rows: [
      {
        label: "Escola",
        previous: "2026.1",
        base: 0,
        transferred: 1,
        both: 2,
        entrants: 3,
        entrantExits: 4,
        originOnly: 5,
        exited: 6,
        pending: 7,
        terminated: 8,
        due: 9,
        renewed: 10,
      },
    ],
  }),
  "finance.overdueList": () => ({
    rows: [
      {
        payer: { name: "Ana" },
        beneficiaries: [{ fullName: "Lucas" }],
        dueDate: "2026-11-03",
        ledger: { overdueDays: 40, collectibleRemainingCents: 999 },
      },
    ],
  }),
  "finance.receivablesSnapshot": () => ({
    expectedThisMonthCents: 1001,
    receivedThisMonthCents: 303,
    overdueCents: 607,
    ageBuckets: { days1To7Cents: 202, days8To30Cents: 103, days30PlusCents: 302 },
  }),
  "dashboard.leadPerformance": () => [{ source: null, owner: "Ana", leads: 11, enrolled: 3 }],
  "dashboard.enrollmentProduction": () => [{ month: "2026-01", owner: "Pedro", count: 2 }],
  "finance.contractClosings": () => ({
    months: [{ month: "2026-01", count: 3, projectedCents: 12345, monthlyEquivalentCents: 4115 }],
    incompleteCount: 1,
  }),
  "dashboard.teachingActivity": () => [
    { name: "A", active: 5, capacity: 9, pending: 2, present: 15, marked: 20 },
  ],
  "dashboard.placementDemand": () => [
    { semesterName: "2084.1", stage: "E1", format: null, waiting: 4, seats: 0 },
  ],
  "dashboard.schoolRetention": () => ({
    periods: [{ name: "2026.1", base: 7, lost: 1 }],
    renewal: { eligible: 4, enrolled: 3, declined: 1 },
    cutoff: "2026-12-13",
  }),
  "dashboard.home": () => ({
    studentAges: [{ label: "Adultos", count: 7 }],
    leadConversion: { month: "2026-12", leads: 6, converted: 4 },
    school: {
      month: "2026-12",
      students: { value: 3 },
      enrollments: { value: 2 },
      trials: { value: 1 },
    },
    groups: [{ area: "school", title: "Aulas", total: 3, historyTotal: 1 }],
  }),
  "dashboard.pendingLessonSummaries": () => [{ teacherName: "Ana", total: 4, high: 3, low: 1 }],
  "dashboard.adminMetrics": () => ({
    activeStudents: { total: 23, newThisMonth: 3 },
    operationalWarnings: { totalUntakenSessions: 1 },
  }),
  "teachingPrograms.directory": () => ({
    tracks: [
      {
        name: "T",
        stages: [
          {
            name: "E",
            classCount: 2,
            studentCount: 10,
            teachingPrograms: [
              {
                scheduleType: "REGULAR",
                modality: { weeklyMinutes: 120 },
                _count: { teachingHours: 44 },
              },
            ],
          },
        ],
      },
    ],
  }),
  "semesterOrganization.detail": () => ({ studentsProposed: 8, studentsTotal: 11 }),
  "classes.list": () => ({
    total: 1,
    rows: [{ id: "grupo", portalClassName: "T1", capacity: 10, occupancy: 6 }],
    pageCount: 1,
  }),
  "teachers.metrics": () => ({
    from: "2026-02-01",
    through: "2026-12-13",
    studentCount: 12,
    assessedStudents: 10,
    gradeCount: 34,
    grades: 82.123,
    score: 76.112,
    attendance: { absentMinutes: 30 },
    calls: { due: 8, confirmed: 7 },
  }),
  "finance.installments": () => ({
    view: "grouped",
    pageCount: 1,
    groups: [
      {
        payer: { name: "Ana" },
        beneficiaries: [{ fullName: "Bia" }],
        installmentCount: 4,
        paidAmountCents: 1234,
        collectibleBalanceCents: 4321,
        maxOverdueDays: 15,
      },
    ],
  }),
  "teachers.list": () => ({
    pageCount: 1,
    rows: [
      {
        name: "Ana",
        classCount: 1,
        monthlyHours: { plannedMinutes: 120, completedMinutes: 60 },
        appointmentHours: { plannedMinutes: 45, completedMinutes: 30 },
      },
    ],
  }),
  "finance.listContracts": () => ({
    total: 1,
    pageSize: 25,
    rows: [
      {
        student: { fullName: "Leo" },
        payer: { name: "Ana" },
        startsOn: "2026-02-01",
        endsOn: "2026-06-30",
        paymentProgress: { total: 5, paid: 2, waived: 1, cancelled: 0 },
      },
    ],
  }),
  "classes.rosterAverages": () => ({
    attendance: { average: 77.123, count: 9 },
    score: { average: 80.1, count: 7 },
  }),
};
