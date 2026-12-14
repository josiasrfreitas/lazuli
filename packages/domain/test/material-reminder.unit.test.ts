import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type MaterialSaleInstallment,
  materialReminderState,
  materialSalePaid,
  stageMaterialAttention,
} from "../src/material-reminder.js";
void it("shows attention only within sixty civil days of the academic plan end", () => {
  assert.equal(materialReminderState(null, "2026-10-19"), null);
  assert.equal(materialReminderState("2026-12-19", "2026-10-19"), null);
  assert.equal(materialReminderState("2026-12-18", "2026-10-19"), "soon");
  assert.equal(materialReminderState("2026-10-19", "2026-10-19"), "due");
  assert.equal(materialReminderState("2026-10-18", "2026-10-19"), "due");
});
void it("does not ask to buy a book already included, or when staying in the same stage", () => {
  const base = {
    asOf: "2026-10-19",
    plannedEndOn: "2026-10-31",
    currentStageId: "E1",
    nextStageId: "E2",
    acquiredStageIds: ["E1"],
  };
  assert.deepEqual(stageMaterialAttention(base), { timing: "soon", stagePending: false });
  assert.equal(stageMaterialAttention({ ...base, acquiredStageIds: ["E1", "E2", "T1"] }), null);
  assert.equal(stageMaterialAttention({ ...base, nextStageId: "E1" }), null);
  assert.deepEqual(stageMaterialAttention({ ...base, nextStageId: null }), {
    timing: "soon",
    stagePending: true,
  });
  assert.equal(stageMaterialAttention({ ...base, plannedEndOn: null }), null);
});

function line(
  netPaidCents: number,
  extra: { amountCents?: number; waived?: boolean } = {},
): MaterialSaleInstallment {
  return { amountCents: 36720, waived: false, ...extra, netPaidCents };
}

void it("counts a book as acquired only once its receivable received money", () => {
  assert.equal(materialSalePaid([line(0), line(0)]), false, "open");
  assert.equal(materialSalePaid([line(10000), line(0)]), true, "partially paid");
  assert.equal(materialSalePaid([line(36720), line(36720)]), true, "settled");
  assert.equal(materialSalePaid([line(0)]), false, "fully reversed");
  assert.equal(materialSalePaid([line(0, { waived: true })]), true, "waived");
  assert.equal(materialSalePaid([line(0, { waived: true }), line(0)]), false, "partly waived");
  assert.equal(materialSalePaid([line(0, { amountCents: 0 })]), true, "full scholarship");
  assert.equal(materialSalePaid([]), true, "nothing to collect");
});
