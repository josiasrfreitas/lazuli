import assert from "node:assert/strict";
import { it } from "node:test";
import { buildStudentPeriods, settlementOrderIds } from "../../src/finance/index.js";

const TODAY = "2026-12-20";
const periods = [
  { id: "p-2026-2", name: "2026.2", startDate: "2026-08-01", endDate: "2027-01-31" },
  { id: "p-2025-2", name: "2025.2", startDate: "2025-08-01", endDate: "2026-01-31" },
  { id: "p-2026-1", name: "2026.1", startDate: "2026-02-01", endDate: "2026-07-31" },
];
const annual = {
  id: "annual",
  startsOn: "2026-05-01",
  endsOn: "2027-04-30",
  closed: null,
  orderIds: [],
};

void it("lists periods oldest first with their classes and every contract the term overlaps", () => {
  const result = buildStudentPeriods({
    today: TODAY,
    periods,
    contracts: [annual],
    enrollments: [
      {
        enrollmentId: "e1",
        classId: "c1",
        className: "Adultos Ter/Qui 19h",
        periodId: "p-2026-2",
        stage: "Transitions 1",
      },
      {
        enrollmentId: "e0",
        classId: "c0",
        className: "Teens 3 Sáb 9h",
        periodId: "p-2025-2",
        stage: null,
      },
    ],
  });
  assert.deepEqual(
    result.map((period) => [period.name, period.current, period.contracts.map((row) => row.id)]),
    [
      ["2025.2", false, []],
      ["2026.1", false, ["annual"]],
      ["2026.2", true, ["annual"]],
    ],
  );
  assert.equal(result[0]!.classes[0]!.className, "Teens 3 Sáb 9h");
  assert.deepEqual(result[2]!.classes, [
    { enrollmentId: "e1", classId: "c1", className: "Adultos Ter/Qui 19h", stage: "Transitions 1" },
  ]);
  assert.equal(result[2]!.contracts[0]!.status, "CURRENT");
});

void it("keeps a contract no period covers as its own entry and drops undated contracts", () => {
  const result = buildStudentPeriods({
    today: TODAY,
    periods: [],
    contracts: [
      {
        id: "private",
        startsOn: "2024-02-01",
        endsOn: "2024-06-30",
        closed: "WITHDRAWAL",
        orderIds: ["tuition", "settlement"],
      },
      { id: "undated", startsOn: null, endsOn: null, closed: null, orderIds: [] },
    ],
    enrollments: [],
  });
  assert.deepEqual(result, [
    {
      key: "contract:private",
      periodId: null,
      name: null,
      startDate: "2024-02-01",
      endDate: "2024-06-30",
      current: false,
      classes: [],
      contracts: [
        {
          id: "private",
          startsOn: "2024-02-01",
          endsOn: "2024-06-30",
          status: "TERMINATED",
          orderIds: ["tuition", "settlement"],
        },
      ],
    },
  ]);
});

void it("marks ended and upcoming contracts by today's date", () => {
  const result = buildStudentPeriods({
    today: TODAY,
    periods,
    contracts: [
      { id: "old", startsOn: "2025-08-01", endsOn: "2026-01-31", closed: null, orderIds: [] },
      { id: "next", startsOn: "2027-01-15", endsOn: "2027-12-15", closed: null, orderIds: [] },
      { id: "paused", startsOn: "2027-01-15", endsOn: "2027-12-15", closed: "PAUSE", orderIds: [] },
    ],
    enrollments: [],
  });
  const statuses = Object.fromEntries(
    result.flatMap((period) => period.contracts.map((row) => [row.id, row.status])),
  );
  assert.deepEqual(statuses, { old: "ENDED", next: "UPCOMING", paused: "PAUSED" });
});

void it("names the settlement order only from a termination that created one", () => {
  assert.deepEqual(settlementOrderIds({ terminationSnapshot: { settlementOrderId: "s1" } }), [
    "s1",
  ]);
  assert.deepEqual(settlementOrderIds({ terminationSnapshot: { settlementOrderId: null } }), []);
  assert.deepEqual(settlementOrderIds({ terminationSnapshot: null }), []);
});
