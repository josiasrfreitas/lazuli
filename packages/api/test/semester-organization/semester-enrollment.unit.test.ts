import assert from "node:assert/strict";
import { test } from "node:test";
import type { StudentLedger } from "@lazuli/validators";
import { semesterEnrollment } from "../../src/semester-organization/central/enrollment.js";

const semester = { start: "2027-02-01", end: "2027-07-15" };
const enrollment = (id: string, [start, end]: [string, string]): object => ({
  id,
  contractId: id,
  classes: [],
  agreed: true,
  start,
  end,
  endedOn: null,
  monthly: null,
  former: [],
  rules: [],
  risk: false,
  credits: [],
});
const charge = (enrollmentId: string, facts: object = {}): object => ({
  id: JSON.stringify(facts),
  enrollmentId,
  kind: "MATERIAL",
  description: "",
  cents: 10_000,
  due: "2027-02-10",
  receipts: [],
  canceled: false,
  own: {},
  settled: null,
  extended: null,
  credits: [],
  ...facts,
});
const told = (
  enrollments: object[],
  charges: object[] = [],
): ReturnType<typeof semesterEnrollment> =>
  semesterEnrollment(
    {
      today: "2026-12-27",
      enrollments,
      charges,
      details: { semesters: { new: ["2027.1"] } },
    } as object as StudentLedger,
    semester,
  );

void test("the newest enrollment that reaches the semester is the one told", () => {
  const old = enrollment("old", ["2026-04-15", "2027-04-15"]);
  assert.equal(told([old]).current?.id, "old");
  const { current } = told([old, enrollment("new", ["2027-04-16", "2027-12-15"])]);
  assert.deepEqual([current?.id, current?.semesters], ["new", ["2027.1"]]);
  assert.equal(told([{ ...old, endedOn: "2027-01-10" }]).current, null);
});

void test("without one, the semester has none and the last is told by its end", () => {
  const result = told([enrollment("old", ["2026-02-01", "2026-12-15"])]);
  assert.deepEqual(
    [result.semester, result.current, result.last?.id, result.last?.end],
    ["2027.1", null, "old", "2026-12-15"],
  );
});

void test("the oldest open charge says when, and another enrollment's never counts", () => {
  const rows = [
    enrollment("old", ["2026-02-01", "2026-12-15"]),
    enrollment("new", ["2027-02-01", "2027-12-15"]),
  ];
  assert.equal(told(rows, [charge("old")]).book, null);
  assert.deepEqual(told(rows, [charge("new"), charge("new", { due: "2026-12-20" })]).book, {
    state: "late",
    on: "2026-12-20",
  });
  assert.deepEqual(told(rows, [charge("new", { canceled: true })]).book, {
    state: "canceled",
    on: null,
  });
});
