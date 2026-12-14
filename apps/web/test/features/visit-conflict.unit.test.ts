import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  type ConflictMeeting,
  teacherAvailability,
  teacherConflictMessage,
} from "../../src/features/admissions/visit-conflict.js";

const range = { date: "2026-12-21", startTime: "14:30", endTime: "16:30" };
const teachers = [
  { id: "a", label: "Ana" },
  { id: "b", label: "Bruno" },
  { id: "c", label: "Carla" },
];
const lesson = (teacherId: string, [startTime, endTime]: [string, string]): ConflictMeeting => ({
  date: "2026-12-21",
  startTime,
  endTime,
  className: `T-${teacherId}`,
  teacherId,
  teacherName: teacherId.toUpperCase(),
});

void describe("individual trial availability", () => {
  void it("lists only teachers with no class overlapping the time", () => {
    const result = teacherAvailability(range, {
      teachers,
      meetings: [lesson("a", ["14:00", "15:30"]), lesson("b", ["16:30", "18:00"])],
    });
    assert.deepEqual(
      result.free.map((teacher) => teacher.id),
      ["b", "c"],
    );
    assert.equal(result.busy, 1);
  });

  void it("reports nobody free when every teacher has a class in the range", () => {
    const result = teacherAvailability(range, {
      teachers,
      meetings: [
        lesson("a", ["14:00", "15:30"]),
        lesson("b", ["16:00", "17:30"]),
        lesson("c", ["15:00", "15:45"]),
      ],
    });
    assert.equal(result.free.length, 0);
    assert.equal(result.busy, 3);
  });
});

void describe("individual trial conflict message", () => {
  const empty = { meetings: [], teacherBusy: [], leadBusy: [] };

  void it("names the teacher, the class and its time instead of a cryptic label", () => {
    const message = teacherConflictMessage(range, {
      ...empty,
      teacherName: "Ana",
      meetings: [lesson("a", ["14:00", "15:30"])],
    });
    assert.equal(message, "Ana dá aula na turma T-a das 14:00 às 15:30.");
  });

  void it("explains the lead's own commitment before the teacher's", () => {
    const message = teacherConflictMessage(range, {
      ...empty,
      teacherName: "Ana",
      meetings: [lesson("a", ["14:00", "15:30"])],
      leadBusy: [{ ...range, label: "Nivelamento do lead" }],
    });
    assert.equal(message, "O lead já tem nivelamento marcado nesse horário.");
  });

  void it("has nothing to say when the time is free", () => {
    assert.equal(teacherConflictMessage(range, { ...empty, teacherName: "Ana" }), undefined);
  });
});
