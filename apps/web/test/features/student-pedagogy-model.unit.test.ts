import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateStudentHealth } from "@lazuli/domain";
import {
  heaviestLoss,
  scoreParts,
} from "../../src/features/students/profile/pedagogy/score-parts.js";
import {
  classOutsideHeader,
  monthName,
  scheduleText,
  stagePeriod,
  stagesAround,
} from "../../src/features/students/profile/pedagogy/stage-model.js";

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

void describe("score parts", () => {
  void it("add up to the score and to 100 for any mix of indicators", () => {
    const mixes = [null, 0, 0.7, 0.871, 1].flatMap((attendancePercent) =>
      [[], [75.8], [58, 61, 66]].flatMap((grades) =>
        [0, 1, 3, 14].map((occurrenceCount) => ({ attendancePercent, grades, occurrenceCount })),
      ),
    );
    for (const mix of mixes) {
      const health = calculateStudentHealth({
        ...mix,
        heldSessions: mix.attendancePercent === null ? 0 : 20,
        accompaniedOccurrences: Math.min(1, mix.occurrenceCount),
      });
      const parts = scoreParts(health);
      assert.equal(sum(parts.map((part) => part.max)), health.score === null ? 0 : 100);
      assert.equal(sum(parts.map((part) => part.max - part.lost)), health.score ?? 0);
      assert.ok(parts.every((part) => part.lost >= 0 && part.lost <= part.max));
    }
  });

  void it("name the indicator that takes the most away, and none when nothing does", () => {
    const low = calculateStudentHealth({
      attendancePercent: 0.9,
      grades: [40],
      heldSessions: 10,
      occurrenceCount: 0,
      accompaniedOccurrences: 0,
    });
    assert.equal(heaviestLoss(scoreParts(low))?.key, "grades");
    const full = calculateStudentHealth({
      attendancePercent: 1,
      grades: [100],
      heldSessions: 10,
      occurrenceCount: 0,
      accompaniedOccurrences: 0,
    });
    assert.equal(heaviestLoss(scoreParts(full)), undefined);
  });
});

void describe("enrollment line and stage periods", () => {
  void it("say days that share a time together, in the order of the week", () => {
    assert.equal(
      scheduleText([
        { weekday: "THURSDAY", startTime: "19:00", endTime: "20:30" },
        { weekday: "TUESDAY", startTime: "19:00", endTime: "20:30" },
      ]),
      "Terça e quinta, 19:00 às 20:30",
    );
    assert.equal(
      scheduleText([
        { weekday: "FRIDAY", startTime: "08:00", endTime: "09:00" },
        { weekday: "MONDAY", startTime: "19:00", endTime: "20:00" },
      ]),
      "Segunda, 19:00 às 20:00; sexta, 08:00 às 09:00",
    );
    assert.equal(scheduleText([]), "");
  });

  void it("shorten a period to its months", () => {
    assert.equal(monthName("2026-11"), "Novembro");
    assert.equal(stagePeriod("2026-02-03", "2026-09-30"), "fev a set/2026");
    assert.equal(stagePeriod("2025-11-03", "2026-03-30"), "nov/2025 a mar/2026");
    assert.equal(stagePeriod("2026-02-03", "2026-02-20"), "fev/2026");
    assert.equal(stagePeriod("2027-02-09", null), "desde fev/2027");
  });

  void it("never list a transfer of the same stage as its own past", () => {
    const current = { id: "now", stage: "Connect 2", startDate: "2026-10-01", endDate: null };
    const around = stagesAround(
      [
        { id: "later", stage: "Connect 3", startDate: "2027-02-01", endDate: null },
        current,
        { id: "moved", stage: "Connect 2", startDate: "2026-08-01", endDate: null },
        { id: "first", stage: "Connect 1", startDate: "2026-02-01", endDate: null },
      ],
      current,
    );
    assert.deepEqual(
      [around.previous.map((item) => item.id), around.next.map((item) => item.id)],
      [["first"], ["later"]],
    );
  });

  void it("name the class of a record only when the header does not", () => {
    const enrollment = (
      current: boolean,
      id: string,
    ): Parameters<typeof classOutsideHeader>[0][0] => ({
      current,
      class: { id, schedule: [{ weekday: "MONDAY", startTime: "19:00", endTime: "20:00" }] },
      progress: [{ id, stage: "Connect 1", startDate: "2026-02-01", endDate: null }],
    });
    const rows = [enrollment(true, "now"), enrollment(false, "past")];
    assert.equal(classOutsideHeader(rows, "now"), null);
    assert.equal(classOutsideHeader(rows, "past"), "Connect 1, Segunda, 19:00 às 20:00");
    const two = [enrollment(true, "now"), enrollment(true, "other")];
    assert.equal(classOutsideHeader(two, "now"), "Connect 1, Segunda, 19:00 às 20:00");
  });
});
