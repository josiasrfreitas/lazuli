import assert from "node:assert/strict";
import { it } from "node:test";
import {
  classLine,
  classNameIn,
  type ClassChoice,
} from "../../src/features/students/new-student/modal/class-labels.js";

const choice = (patch: Partial<ClassChoice>): ClassChoice =>
  ({
    id: "a",
    name: "E1-SEG/QUA-14:00",
    stageName: "Essentials 1",
    scheduleType: "REGULAR",
    format: "IN_PERSON",
    teacherId: "camila",
    future: false,
    startDate: new Date("2026-08-03T00:00:00Z"),
    slots: [
      { weekday: "MONDAY", startTime: "14:00", endTime: "15:30" },
      { weekday: "WEDNESDAY", startTime: "14:00", endTime: "15:30" },
    ],
    ...patch,
  }) as ClassChoice;

void it("names a class by its schedule, without the code", () => {
  const only = choice({});
  const line = classLine(only, [only]);
  assert.match(line, /^Essentials 1 · .*14:00–15:30$/u);
  assert.ok(!line.includes(only.name));
  assert.equal(classNameIn(only, [only]).mark, "");
});

void it("tells two classes with the same details apart by the date they started", () => {
  const twins = [choice({}), choice({ id: "b", startDate: new Date("2026-10-12T00:00:00Z") })];
  assert.deepEqual(
    twins.map((item) => classNameIn(item, twins).mark),
    ["Iniciada em 03/08/2026", "Iniciada em 12/10/2026"],
  );
});

void it("shows only the code when not even the date tells them apart", () => {
  const twins = [choice({}), choice({ id: "b", name: "E1-SEG/QUA-14:00-B" })];
  assert.deepEqual(
    twins.map((item) => classLine(item, twins)),
    ["E1-SEG/QUA-14:00", "E1-SEG/QUA-14:00-B"],
  );
});

void it("does not mark classes that differ in the teacher", () => {
  const classes = [choice({}), choice({ id: "b", teacherId: "rafael" })];
  assert.deepEqual(
    classes.map((item) => classNameIn(item, classes).mark),
    ["", ""],
  );
});
