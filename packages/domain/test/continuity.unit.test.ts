import assert from "node:assert/strict";
import { test } from "node:test";
import {
  rankContinuityClasses,
  type ContinuityCandidate,
  type ContinuityOrigin,
} from "../src/index.js";

const evening = [
  { weekday: "MONDAY", startTime: "18:00", endTime: "19:00" },
  { weekday: "WEDNESDAY", startTime: "18:00", endTime: "19:00" },
];
const origin: ContinuityOrigin = {
  classId: "now",
  semesterStart: "2093-02-01",
  stageId: "one",
  nextStageId: "two",
  scheduleType: "REGULAR",
  format: "IN_PERSON",
  teacherId: "teacher",
  slots: evening,
};
const room = (key: string, change: Partial<ContinuityCandidate> = {}): ContinuityCandidate => ({
  key,
  classId: key,
  previousClassId: null,
  semesterStart: "2093-08-01",
  stageId: "two",
  full: false,
  scheduleType: "REGULAR",
  format: "IN_PERSON",
  teacherId: "teacher",
  slots: evening,
  ...change,
});
const order = (
  kind: "ADVANCE" | "REPEAT" | "TRANSFER",
  rooms: ContinuityCandidate[],
): (string | null)[] => {
  const { suggested, classes } = rankContinuityClasses({ origin, kind }, rooms);
  return [suggested?.key ?? null, ...classes.map((item) => item.key)];
};

void test("suggests the following stage on the same days, time and with the same teacher", () => {
  const rooms = [
    room("other-days", { slots: [{ weekday: "TUESDAY", startTime: "18:00", endTime: "19:00" }] }),
    room("other-teacher", { teacherId: "someone" }),
    room("later", { slots: evening.map((slot) => ({ ...slot, startTime: "20:00" })) }),
    room("alike"),
    room("same-stage", { stageId: "one" }),
  ];
  assert.deepEqual(order("ADVANCE", rooms), [
    "alike",
    "alike",
    "other-teacher",
    "later",
    "other-days",
    "same-stage",
  ]);
  assert.equal(order("REPEAT", rooms)[0], "same-stage");
});

void test("prefers a class with a seat, and changes class inside the semester", () => {
  assert.equal(
    order("ADVANCE", [room("full", { full: true }), room("free", { teacherId: "x" })])[0],
    "free",
  );
  assert.equal(
    order("TRANSFER", [
      room("next", { stageId: "one" }),
      room("beside", { stageId: "one", semesterStart: origin.semesterStart }),
    ])[0],
    "beside",
  );
});

void test("suggests nothing when no class teaches the stage, and keeps the others to choose", () => {
  assert.deepEqual(order("ADVANCE", [room("same", { stageId: "one" })]), [null, "same"]);
});
