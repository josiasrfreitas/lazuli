import assert from "node:assert/strict";
import { it } from "node:test";

import { openConflict } from "../../../src/features/class-formation/placement-model";

type Course = Parameters<typeof openConflict>[0][number] & { id: string };
const progress = (leaves?: string): Course => ({
  id: "progress",
  enrollmentId: "enrollment",
  enrollment: {
    classId: "old",
    actions: leaves ? [{ effectiveDate: new Date(leaves) }] : [],
  },
  stage: { track: { stages: [{ id: "one" }, { id: "two" }] } },
});
const entry = { source: undefined, stageId: "two", plan: undefined, on: "01/02/2027" };

void it("warns of an open enrollment on the track while the entry is still being filled in", () => {
  assert.equal(openConflict([progress()], entry)?.id, "progress");
  assert.equal(openConflict([progress()], { ...entry, stageId: "other" }), undefined);
});

void it("has nothing to warn when it is the origin, or ends before the entry", () => {
  assert.equal(openConflict([progress()], { ...entry, source: progress() }), undefined);
  assert.equal(openConflict([progress("2027-01-15")], entry), undefined);
  assert.equal(openConflict([progress("2027-03-15")], entry)?.id, "progress");
});

void it("warns of the same class whatever the stage", () => {
  const same = { ...entry, stageId: "other", plan: { classId: "old" } };
  assert.equal(openConflict([progress()], same)?.id, "progress");
});
