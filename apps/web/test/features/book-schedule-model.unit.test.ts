import assert from "node:assert/strict";
import { it } from "node:test";
import {
  evenAmounts,
  methodMix,
  scheduleIssue,
  scheduleView,
  withAmount,
  withLineCount,
} from "../../src/features/contracts/book-schedule-model.js";

const methods = [
  { code: "PIX", name: "Pix", allowsExternalInstallments: false },
  { code: "CREDIT", name: "Crédito", allowsExternalInstallments: true },
];
const credit = { method: "CREDIT", externalInstallments: 2 };

void it("splits evenly by default and keeps the remainder on the last receivable", () => {
  assert.deepEqual(evenAmounts(60_001, 2), [30_000, 30_001]);
});

void it("lets one amount change while the last receivable closes the total", () => {
  const schedule = withAmount([credit, credit], {
    index: 0,
    amountCents: 20_000,
    netCents: 60_000,
  });
  assert.deepEqual(
    schedule.map((line) => line.amountCents),
    [20_000, 40_000],
  );
  assert.equal(scheduleIssue(schedule, 60_000), "");
  assert.match(
    scheduleIssue(
      withAmount(schedule, { index: 0, amountCents: 70_000, netCents: 60_000 }),
      60_000,
    ),
    /passam do total/,
  );
});

void it("returns to the even split when the number of receivables changes", () => {
  const custom = withAmount([credit, credit], { index: 0, amountCents: 20_000, netCents: 60_000 });
  const resized = withLineCount(custom, 3);
  assert.equal(resized.length, 3);
  assert.ok(resized.every((line) => line.amountCents === undefined));
});

void it("applies a manual fee over the configured rate and shows the method mix", () => {
  const view = scheduleView({
    schedule: [
      { ...credit, cardFeePct: 4.5 },
      { method: "PIX", externalInstallments: 1 },
    ],
    netCents: 60_000,
    anchor: "2026-12-11",
    methods,
    rates: { "1": 10, "2": 10 },
  });
  assert.equal(view[0]?.rate, 4.5);
  assert.equal(view[0]?.defaultRate, 10);
  assert.equal(view[1]?.totalCents, 30_000);
  assert.equal(view[1]?.due, "2027-01-11");
  assert.equal(
    methodMix([credit, { method: "PIX", externalInstallments: 1 }], methods),
    "Crédito 2× + Pix",
  );
});
