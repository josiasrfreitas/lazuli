import assert from "node:assert/strict";
import { it } from "node:test";

import { atRisk, planMetrics } from "../src/index.js";

const plan = { id: "room", active: true, enrolledStudentIds: ["1", "2", "3"] };
const row: Parameters<typeof planMetrics>[0]["placements"][number] = {
  planId: "room",
  studentId: "4",
  declinedAt: null,
  confirmation: "PRECONFIRMED",
  entryStatus: null,
  continuity: "STAY",
};
const board = (placements: (typeof row)[] = []): Parameters<typeof planMetrics>[0] => ({
  semester: { formationRiskLimit: 4 },
  placements,
  waitingLeads: [{ allocationPlanId: "room" }, { allocationPlanId: null }],
});

void it("counts each student once, confirmed over preconfirmed, with leads apart", () => {
  assert.deepEqual(
    planMetrics(
      board([
        row,
        { ...row, studentId: "1" },
        { ...row, studentId: "5", confirmation: "CONFIRMED", entryStatus: "SCHEDULED" },
        { ...row, studentId: "6", confirmation: "PENDING" },
        { ...row, studentId: "7", confirmation: "PENDING", continuity: "LEAVING" },
        { ...row, studentId: "8", planId: "other" },
      ]),
      plan,
    ),
    { expected: 5, confirmed: 4, preconfirmed: 1, pending: 1, leads: 1 },
  );
});

void it("puts at risk an open class below the minimum", () => {
  assert.equal(atRisk(board(), plan), true);
  assert.equal(atRisk(board([row]), plan), false);
  assert.equal(atRisk(board(), { ...plan, active: false }), false);
});
