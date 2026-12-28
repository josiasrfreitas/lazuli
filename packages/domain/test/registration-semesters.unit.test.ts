import assert from "node:assert/strict";
import { it } from "node:test";
import {
  assumedSemesterNames,
  lastDayOf,
  semestersOf,
  semestersWithComing,
} from "../src/registration-semesters.js";

const SEMESTERS = [
  { id: "c", name: "2027.1", start: "2027-01-16", end: "2027-06-19" },
  { id: "a", name: "2026.1", start: "2026-01-17", end: "2026-06-19" },
  { id: "b", name: "2026.2", start: "2026-07-18", end: "2026-12-18" },
];
type Day = string | null;
const of = (...[start, end, ...classes]: [Day, Day, ...string[]]): string[] =>
  semestersOf({ start, end, classSemesterIds: classes }, SEMESTERS).map(({ name }) => name);
/** With a mark on the ones the school has not registered. */
const all = (...[start, end, ...classes]: [Day, Day, ...string[]]): string[] =>
  semestersWithComing({ start, end, classSemesterIds: classes }, SEMESTERS).map(
    ({ name, recorded }) => (recorded ? name : `${name}?`),
  );
const names = (start: string, end: string): string[] => assumedSemesterNames({ start, end });

void it("a contract signed in December is of the semester that starts in January", () => {
  assert.deepEqual(of("2025-12-09", "2026-07-17", "a"), ["2026.1"]);
  assert.deepEqual(of("2025-12-09", "2026-07-17"), ["2026.1"]);
});

void it("the last installment in January does not take it to the next semester", () => {
  assert.deepEqual(of("2026-07-18", "2027-01-31", "b"), ["2026.2"]);
});

void it("a longer one is of every semester it has at least half of, oldest first", () => {
  assert.deepEqual(of("2026-01-20", "2027-07-31", "b"), ["2026.1", "2026.2", "2027.1"]);
  assert.deepEqual(of("2026-04-01", "2026-07-17"), ["2026.1"]);
});

void it("a class counts with a month of it, and not for the days around a renewal", () => {
  assert.deepEqual(of("2026-05-21", "2027-01-31", "a", "b"), ["2026.1", "2026.2"]);
  assert.deepEqual(of("2026-05-22", "2027-01-31", "a", "b"), ["2026.2"]);
});

void it("one too short for any is of its class, or of the first semester it reaches", () => {
  assert.deepEqual(of("2025-07-04", "2026-01-27", "a"), ["2026.1"]);
  assert.deepEqual(of("2026-06-10", "2026-07-25"), ["2026.1"]);
  assert.deepEqual(of("2025-02-01", "2025-08-01"), []);
  assert.deepEqual(of(null, null, "b"), ["2026.2"]);
});

void it("without semesters on record, the period is named by the calendar of the year", () => {
  assert.deepEqual(names("2024-12-09", "2025-07-17"), ["2025.1"]);
  assert.deepEqual(names("2025-01-06", "2026-01-06"), ["2025.1", "2025.2"]);
  assert.deepEqual(names("2025-07-01", "2025-07-02"), ["2025.2"]);
  assert.deepEqual(names("2025-03-10", "2025-03-01"), ["2025.1"]);
});

void it("one that ended early goes only until the day before", () => {
  assert.equal(lastDayOf({ end: "2024-12-20", endedOn: "2024-03-01" }), "2024-02-29");
  assert.equal(lastDayOf({ end: "2024-12-20", endedOn: "2025-02-01" }), "2024-12-20");
  assert.equal(lastDayOf({ end: "2024-12-20", endedOn: null }), "2024-12-20");
  assert.deepEqual(names("2024-01-10", lastDayOf({ end: "2024-12-20", endedOn: "2024-03-25" })), [
    "2024.1",
  ]);
});

void it("a contract that goes past the last semester on record is also of the ones to come", () => {
  assert.deepEqual(all("2027-01-20", "2027-12-20", "c"), ["2027.1", "2027.2?"]);
  assert.deepEqual(all("2027-07-20", "2028-06-20"), ["2027.2?", "2028.1?"]);
  assert.deepEqual(all("2027-01-10", "2027-08-10", "c"), ["2027.1"]);
  // What came before the first one on record is left as it is known.
  assert.deepEqual(all("2025-07-04", "2026-01-27", "a"), ["2026.1"]);
  assert.deepEqual(all(null, null, "b"), ["2026.2"]);
});
