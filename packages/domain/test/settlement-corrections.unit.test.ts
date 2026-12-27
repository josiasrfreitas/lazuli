import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  completedDiscount,
  settlementCorrections,
  type SettlementHistory,
} from "../src/settlement-corrections.js";

/** R$ 1.000,00 due 31/01 at 2% a month: 66.67 cents a day. */
const base: SettlementHistory = {
  nominalCents: 100_000,
  terms: { dueDate: "2026-01-31", monthlyPct: 2, discountPct: 20 },
  payments: [],
  refunds: [],
  principalAdjustments: [],
  chargeAdjustments: [],
  postedInterest: [],
  suspensions: [],
  grantDates: [],
};
const AGREED = "2026-02-10";
/** 667 of interest posted, 500 forgiven, due date moved to 20/02. */
const negotiated = {
  chargeAdjustments: [{ date: AGREED, amountCents: -500 }],
  suspensions: [{ date: AGREED, newDueDate: "2026-02-20" }],
};
const agreedInterest = { date: AGREED, amountCents: 667 };
const paidInterest = { date: "2026-02-05", amountCents: 333 };

void describe("corrections for a payment dated before facts already on the books", () => {
  void it("cancels what an agreement booked after the installment was already settled", () => {
    // 5 days: 333. The payment posts 333 on top of the agreement's 667.
    const history = {
      ...base,
      ...negotiated,
      payments: [{ date: "2026-02-05", amountCents: 100_333 }],
      postedInterest: [paidInterest, agreedInterest],
    };
    assert.deepEqual(settlementCorrections(history, AGREED), {
      interest: [{ date: AGREED, amountCents: -667 }],
      waivers: [{ date: AGREED, amountCents: 500 }],
      balanceCents: 0,
    });
  });

  void it("keeps only the forgiveness that still had charges to forgive after a partial payment", () => {
    // 333 paid, 80,333 of principal left; five more days add 268: 601 accrued on 10/02.
    // Only those 268 could be forgiven, so 232 of the 500 come back.
    const history = {
      ...base,
      ...negotiated,
      payments: [{ date: "2026-02-05", amountCents: 20_000 }],
      postedInterest: [paidInterest, agreedInterest],
    };
    assert.deepEqual(settlementCorrections(history, AGREED), {
      interest: [{ date: AGREED, amountCents: -399 }],
      waivers: [{ date: AGREED, amountCents: 232 }],
      balanceCents: 80_333,
    });
  });

  void it("changes nothing when the books already agree with the dated history", () => {
    const history = {
      ...base,
      ...negotiated,
      payments: [{ date: "2026-02-15", amountCents: 20_167 }],
      postedInterest: [agreedInterest],
    };
    assert.deepEqual(settlementCorrections(history, "2026-02-15"), {
      interest: [],
      waivers: [],
      balanceCents: 80_000,
    });
  });

  void it("does not depend on the order of fees and forgiveness recorded on the same day", () => {
    const fee = { date: AGREED, amountCents: 500 };
    const waiver = { date: AGREED, amountCents: -1167 };
    for (const chargeAdjustments of [
      [waiver, fee],
      [fee, waiver],
    ])
      assert.deepEqual(
        settlementCorrections(
          { ...base, chargeAdjustments, postedInterest: [agreedInterest] },
          AGREED,
        ),
        { interest: [], waivers: [], balanceCents: 100_000 },
      );
  });

  void it("replaces only the interest that was new on the receipt's date", () => {
    // 10/02: 667 accrued, 300 paid, 367 still open. 20/02: 667 more, replaced by nothing.
    // Entered first, the receipt of 20/02 had replaced the whole 1,333.
    const { waivers, balanceCents } = settlementCorrections(
      {
        ...base,
        payments: [
          { date: AGREED, amountCents: 300 },
          { date: "2026-02-20", amountCents: 1000 },
        ],
        postedInterest: [agreedInterest, { date: "2026-02-20", amountCents: 1333 }],
        chargeAdjustments: [{ date: "2026-02-20", amountCents: -1333, waives: "newInterest" }],
      },
      "2026-02-20",
    );
    assert.deepEqual(waivers, [{ date: "2026-02-20", amountCents: 667 }]);
    assert.equal(balanceCents, 100_000 + 667 - 1300);
  });

  void it("keeps money held beyond the debt apart until a refund gives it back", () => {
    // 1,006.67 settle on 10/02; 300 more on 15/02 were held until 500 went back on 25/02.
    const history = {
      ...base,
      payments: [
        { date: AGREED, amountCents: 100_667, sourceId: "first" },
        { date: "2026-02-15", amountCents: 30_000, sourceId: "second" },
      ],
      refunds: [{ date: "2026-02-25", amountCents: 50_000, sourceId: "first" }],
      postedInterest: [agreedInterest],
    };
    assert.equal(settlementCorrections(history, "2026-02-15").balanceCents, -30_000);
    assert.equal(settlementCorrections(history, "2026-02-25").balanceCents, 20_000);
  });

  void it("reports money left over instead of hiding it when the principal was reduced later", () => {
    const history = {
      ...base,
      principalAdjustments: [{ date: AGREED, amountCents: -10_000 }],
      payments: [{ date: "2026-02-05", amountCents: 100_333 }],
      postedInterest: [paidInterest],
    };
    assert.equal(settlementCorrections(history, AGREED).balanceCents, -10_000);
  });
});

void describe("corrections after a receipt was cancelled", () => {
  // 200 of 25/01 were cancelled; 100 of 10/02 had found 533 of interest on 80,000, not 667.
  const cancelled = {
    ...base,
    payments: [{ date: AGREED, amountCents: 10_000 }],
    postedInterest: [{ date: AGREED, amountCents: 533 }],
  };

  void it("posts the interest that the standing receipt would have found", () => {
    assert.deepEqual(settlementCorrections(cancelled, AGREED), {
      interest: [{ date: AGREED, amountCents: 134 }],
      waivers: [],
      balanceCents: 90_667,
    });
  });

  void it("waives it too when that receipt had waived everything or replaced the interest", () => {
    for (const waives of ["everything", "newInterest"] as const) {
      const waiver = { date: AGREED, amountCents: -533, sourceId: "receipt", waives };
      const result = settlementCorrections({ ...cancelled, chargeAdjustments: [waiver] }, AGREED);
      assert.deepEqual(result.waivers, [{ date: AGREED, amountCents: -134, sourceId: "receipt" }]);
      assert.equal(result.balanceCents, 90_000);
    }
  });

  void it("leaves history without posted interest alone", () => {
    const result = settlementCorrections({ ...cancelled, postedInterest: [] }, AGREED);
    assert.deepEqual(result, { interest: [], waivers: [], balanceCents: 90_000 });
  });
});

void describe("punctuality discount completed by receipts entered out of order", () => {
  const first = { date: "2026-01-20", amountCents: 60_000 };
  const second = { date: "2026-01-25", amountCents: 20_000 };
  const earned = { date: "2026-01-25", amountCents: 20_000, granted: false };

  void it("is earned on the date the receipts reach the discounted price", () => {
    assert.deepEqual(completedDiscount({ ...base, payments: [second, first] }), earned);
    const short = { ...second, amountCents: 19_999 };
    assert.equal(completedDiscount({ ...base, payments: [short, first] }), null);
  });

  void it("does not depend on what happened after that date", () => {
    const later = { ...base, ...negotiated, postedInterest: [agreedInterest] };
    const extra = { date: AGREED, amountCents: 5000 };
    assert.deepEqual(completedDiscount({ ...later, payments: [second, first, extra] }), earned);
  });

  void it("is only earned late on a receipt where staff granted it", () => {
    // 66.67 a day on 1,000 until 10/02: 80,667 settle with the discount.
    const late = { date: AGREED, amountCents: 20_667 };
    const history = { ...base, payments: [first, late], postedInterest: [agreedInterest] };
    assert.equal(completedDiscount(history), null);
    const onTimeFirst = { ...history, postedInterest: [{ date: AGREED, amountCents: 267 }] };
    assert.deepEqual(completedDiscount({ ...onTimeFirst, grantDates: [AGREED] }), {
      date: AGREED,
      amountCents: 20_000,
      granted: true,
    });
  });
});
