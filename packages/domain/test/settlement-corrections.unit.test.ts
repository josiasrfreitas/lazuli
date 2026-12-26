import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { completedDiscountCents, settlementCorrections } from "../src/settlement-corrections.js";
import type { SettlementInput } from "../src/payment-settlement.js";

/** R$ 1.000,00 due 31/01 at 2% a month: 66.67 cents a day. */
const base: SettlementInput = {
  nominalCents: 100_000,
  terms: { dueDate: "2026-01-31", monthlyPct: 2, discountPct: 20 },
  payments: [],
  principalAdjustments: [],
  postedInterestCents: 0,
  effectiveDate: "2026-02-10",
};
/** Agreement of 10/02: 667 of interest posted, 500 forgiven, due date moved to 20/02. */
const negotiated = {
  chargeAdjustments: [{ date: "2026-02-10", amountCents: -500 }],
  suspensions: [{ date: "2026-02-10", newDueDate: "2026-02-20" }],
};

void describe("corrections for a payment dated before facts already on the books", () => {
  void it("cancels what an agreement booked after the installment was already settled", () => {
    // 5 days: 333. The payment posts 333 on top of the agreement's 667.
    assert.deepEqual(
      settlementCorrections({
        ...base,
        ...negotiated,
        payments: [{ date: "2026-02-05", amountCents: 100_333 }],
        postedInterestCents: 1000,
      }),
      {
        interestCents: -667,
        reductions: [{ date: "2026-02-10", amountCents: 500 }],
        balanceCents: 0,
      },
    );
  });

  void it("keeps only the forgiveness that still had charges to forgive after a partial payment", () => {
    // 333 paid, 80,333 of principal left; five more days add 268: 601 accrued on 10/02.
    // Only those 268 could be forgiven, so 232 of the 500 come back.
    assert.deepEqual(
      settlementCorrections({
        ...base,
        ...negotiated,
        payments: [{ date: "2026-02-05", amountCents: 20_000 }],
        postedInterestCents: 1000,
      }),
      {
        interestCents: -399,
        reductions: [{ date: "2026-02-10", amountCents: 232 }],
        balanceCents: 80_333,
      },
    );
  });

  void it("changes nothing when the books already agree with the dated history", () => {
    assert.deepEqual(
      settlementCorrections({
        ...base,
        ...negotiated,
        payments: [{ date: "2026-02-15", amountCents: 20_167 }],
        postedInterestCents: 667,
        effectiveDate: "2026-02-15",
      }),
      { interestCents: 0, reductions: [], balanceCents: 80_000 },
    );
  });

  void it("does not depend on the order of fees and forgiveness recorded on the same day", () => {
    for (const chargeAdjustments of [
      [
        { date: "2026-02-10", amountCents: -1167 },
        { date: "2026-02-10", amountCents: 500 },
      ],
      [
        { date: "2026-02-10", amountCents: 500 },
        { date: "2026-02-10", amountCents: -1167 },
      ],
    ])
      assert.deepEqual(
        settlementCorrections({ ...base, chargeAdjustments, postedInterestCents: 667 }),
        { interestCents: 0, reductions: [], balanceCents: 100_000 },
      );
  });

  void it("reports money left over instead of hiding it when the principal was reduced later", () => {
    const result = settlementCorrections({
      ...base,
      principalAdjustments: [{ date: "2026-02-10", amountCents: -10_000 }],
      payments: [{ date: "2026-02-05", amountCents: 100_333 }],
      postedInterestCents: 333,
    });
    assert.equal(result.balanceCents, -10_000);
  });
});

void describe("punctuality discount completed by receipts entered out of order", () => {
  const onTime = { ...base, effectiveDate: "2026-01-25" };
  const first = { date: "2026-01-20", amountCents: 60_000 };

  void it("is earned once together they reach the discounted price by the due date", () => {
    for (const [amountCents, discountCents] of [
      [20_000, 20_000],
      [19_999, 0],
    ] as const) {
      const payments = [first, { date: "2026-01-25", amountCents }];
      assert.equal(completedDiscountCents({ ...onTime, payments }), discountCents);
    }
  });

  void it("is not earned after the due date nor granted twice", () => {
    const payments = [first, { date: "2026-02-10", amountCents: 20_000 }];
    assert.equal(completedDiscountCents({ ...base, payments }), 0);
    const principalAdjustments = [{ date: "2026-01-25", amountCents: -20_000 }];
    assert.equal(completedDiscountCents({ ...onTime, payments, principalAdjustments }), 0);
  });
});
