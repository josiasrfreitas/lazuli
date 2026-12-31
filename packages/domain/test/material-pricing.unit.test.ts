import assert from "node:assert/strict";
import { it } from "node:test";
import {
  cardFeeQuote,
  isCardFee,
  materialFinalPriceQuote,
  materialFinalSaleQuote,
  materialPriceQuote,
  materialScholarshipQuote,
  materialInstallmentPlan,
  reversedCardFeeCents,
} from "../src/material-pricing.js";

void it("uses the negotiated cash total and passes the selected card rate to the customer", () => {
  const cash = materialFinalPriceQuote({ cashCents: 60_000, cardFeePct: 0 });
  const card = materialFinalPriceQuote({ cashCents: 60_000, cardFeePct: 10 });
  assert.deepEqual(cash, { cashCents: 60_000, totalCents: 60_000 });
  assert.deepEqual(card, { cashCents: 60_000, totalCents: 66_667 });
  assert.deepEqual(
    materialFinalSaleQuote({
      quote: card,
      payment: "INSTALLMENTS",
      priceOverrideCents: 50_000,
      scholarshipPct: 0,
      cardFeePct: 10,
    }),
    { chargedCents: 55_556, receivableCents: 50_000, feeCents: 5_556 },
  );
});

void it("derives the school cash price from agreed card totals and the global fee", () => {
  assert.deepEqual(
    materialPriceQuote({ installments: 6, installmentCents: 12300, cardFeePct: 10 }),
    {
      installments: 6,
      installmentCents: 12300,
      totalCents: 73800,
      cashCents: 66420,
    },
  );
  assert.deepEqual(
    materialPriceQuote({ installments: 6, installmentCents: 13600, cardFeePct: 10 }),
    {
      installments: 6,
      installmentCents: 13600,
      totalCents: 81600,
      cashCents: 73440,
    },
  );
});

void it("rounds net once to cents and supports zero or full fee", () => {
  assert.equal(
    materialPriceQuote({ installments: 3, installmentCents: 1001, cardFeePct: 10 }).cashCents,
    2703,
  );
  assert.equal(
    materialPriceQuote({ installments: 1, installmentCents: 5, cardFeePct: 10 }).cashCents,
    5,
  );
  assert.equal(
    materialPriceQuote({ installments: 6, installmentCents: 12300, cardFeePct: 0 }).cashCents,
    73800,
  );
  assert.equal(
    materialPriceQuote({ installments: 6, installmentCents: 12300, cardFeePct: 100 }).cashCents,
    0,
  );
  assert.equal(
    materialPriceQuote({ installments: 6, installmentCents: 0, cardFeePct: 10 }).cashCents,
    0,
  );
});

void it("rejects invalid quantities, amounts and fee precision", () => {
  for (const [count, cents, discount] of [
    [0, 100, 10],
    [1.5, 100, 10],
    [6, -1, 10],
    [6, 1.5, 10],
    [2, 2147483647, 10],
    [6, 100, 101],
    [6, 100, 0.12345],
  ] as const) {
    assert.throws(
      () =>
        materialPriceQuote({ installments: count, installmentCents: cents, cardFeePct: discount }),
      /Invalid material pricing terms/u,
    );
  }
});

void it("divides two books over the agreed six installments without changing the acquisition total", () => {
  const quote = materialPriceQuote({ installments: 12, installmentCents: 13600, cardFeePct: 10 });
  const sale = materialScholarshipQuote({
    quote,
    payment: "INSTALLMENTS",
    scholarshipPct: 0,
    cardFeePct: 10,
  });
  assert.equal(sale.chargedCents, 163200);
  assert.equal(sale.receivableCents, 146880);
  assert.deepEqual(materialInstallmentPlan(sale.chargedCents, 6), {
    installmentCount: 6,
    installmentCents: 27200,
    lastInstallmentCents: 27200,
  });
  assert.deepEqual(materialInstallmentPlan(sale.chargedCents, 12), {
    installmentCount: 12,
    installmentCents: 13600,
    lastInstallmentCents: 13600,
  });
});

void it("applies scholarship and fees to the negotiated total and keeps the cent remainder in the last installment", () => {
  const quote = materialPriceQuote({ installments: 12, installmentCents: 13600, cardFeePct: 10 });
  const sale = materialScholarshipQuote({
    quote,
    payment: "INSTALLMENTS",
    priceOverrideCents: 150001,
    scholarshipPct: 0,
    cardFeePct: 10,
  });
  assert.equal(sale.chargedCents, 150001);
  assert.equal(sale.receivableCents, 135001);
  assert.deepEqual(materialInstallmentPlan(sale.chargedCents, 6), {
    installmentCount: 6,
    installmentCents: 25000,
    lastInstallmentCents: 25001,
  });
  const scholarship = materialScholarshipQuote({
    quote,
    payment: "INSTALLMENTS",
    priceOverrideCents: 150000,
    scholarshipPct: 20,
    cardFeePct: 10,
  });
  assert.equal(scholarship.chargedCents, 120000);
  assert.equal(scholarship.receivableCents, 108000);
  assert.equal(
    materialScholarshipQuote({
      quote,
      payment: "CASH",
      priceOverrideCents: 150000,
      scholarshipPct: 0,
      cardFeePct: 10,
    }).receivableCents,
    150000,
  );
  assert.equal(quote.totalCents, 163200);
});

void it("rejects installments smaller than one cent and invalid negotiated prices", () => {
  for (const count of [0, 1.5, 101])
    assert.throws(() => materialInstallmentPlan(100, count), /quantidade de parcelas/);
  const quote = materialPriceQuote({ installments: 6, installmentCents: 13600, cardFeePct: 10 });
  for (const priceOverrideCents of [0, -1, 1.5, Number.NaN])
    assert.throws(
      () =>
        materialScholarshipQuote({
          quote,
          payment: "CASH",
          priceOverrideCents,
          scholarshipPct: 0,
          cardFeePct: 10,
        }),
      /valor de material/,
    );
});

void it("charges the card fee to the student on top of the price, or takes it from the school", () => {
  const quote = { priceCents: 106_650, cardFeePct: 10 };
  assert.deepEqual(cardFeeQuote({ ...quote, bearer: "STUDENT" }), {
    feeCents: 11_850,
    chargedCents: 118_500,
    schoolCents: 106_650,
  });
  assert.deepEqual(cardFeeQuote({ ...quote, bearer: "SCHOOL" }), {
    feeCents: 10_665,
    chargedCents: 106_650,
    schoolCents: 95_985,
  });
});

void it("rounds the card fee to whole cents and always adds up", () => {
  for (const priceCents of [0, 1, 2, 99, 333, 10_001, 106_651])
    for (const cardFeePct of [0, 0.0001, 2.39, 7, 11.5, 13.75, 99.99])
      for (const bearer of ["STUDENT", "SCHOOL"] as const) {
        const quote = cardFeeQuote({ priceCents, cardFeePct, bearer });
        assert.equal(quote.chargedCents - quote.feeCents, quote.schoolCents);
        assert.ok(Number.isInteger(quote.feeCents) && quote.feeCents >= 0);
        assert.equal(bearer === "STUDENT" ? quote.schoolCents : quote.chargedCents, priceCents);
      }
  assert.equal(
    cardFeeQuote({ priceCents: 333, cardFeePct: 11.5, bearer: "SCHOOL" }).feeCents,
    38,
    "38,295 cents",
  );
  assert.throws(
    () => cardFeeQuote({ priceCents: 1000, cardFeePct: 100, bearer: "SCHOOL" }),
    /válidos/,
  );
});

void it("returns the card fee with the books, to the last cent", () => {
  const fee = { feeCents: 8_160, booksCents: 73_440 };
  assert.equal(reversedCardFeeCents({ ...fee, reversedCents: 0 }), 0);
  assert.equal(reversedCardFeeCents({ ...fee, reversedCents: 36_720 }), 4_080);
  assert.equal(reversedCardFeeCents({ ...fee, reversedCents: 73_440 }), 8_160);
  // Three uneven parts: what is rounded in one is corrected in the next.
  const thirds = [3_333, 6_666, 10_000].map((reversedCents) =>
    reversedCardFeeCents({ feeCents: 101, booksCents: 10_000, reversedCents }),
  );
  assert.deepEqual(thirds, [34, 67, 101]);
  const most = 2_147_483_647;
  assert.equal(
    reversedCardFeeCents({ feeCents: most, booksCents: most, reversedCents: most - 1 }),
    most - 1,
  );
  assert.equal(reversedCardFeeCents({ feeCents: 0, booksCents: 0, reversedCents: 0 }), 0);
});

void it("accepts the fee worked out from the price or from the card slip, and no other", () => {
  const book = { priceCents: 9_004, cardFeePct: 10, bearer: "STUDENT" as const };
  const accepted = [999, 1_000, 1_001, 1_002].filter((feeCents) =>
    isCardFee({ ...book, feeCents }),
  );
  assert.deepEqual(accepted, [1_000, 1_001], "R$ 100,04 and R$ 100,05 both leave R$ 90,04");
  assert.equal(isCardFee({ ...book, bearer: "SCHOOL", feeCents: 900 }), true);
  assert.equal(isCardFee({ ...book, bearer: "SCHOOL", feeCents: 901 }), false);
  for (const cardFeePct of [0, 2.39, 10, 11.5, 33.3333])
    for (let slipCents = 9_990; slipCents <= 10_010; slipCents++) {
      const { schoolCents } = cardFeeQuote({ priceCents: slipCents, cardFeePct, bearer: "SCHOOL" });
      const feeCents = slipCents - schoolCents;
      assert.ok(isCardFee({ priceCents: schoolCents, cardFeePct, bearer: "STUDENT", feeCents }));
    }
});

void it("allows one free installment and keeps all spare cents on the last paid one", () => {
  assert.deepEqual(materialInstallmentPlan(0, 1), {
    installmentCount: 1,
    installmentCents: 0,
    lastInstallmentCents: 0,
  });
  assert.deepEqual(materialInstallmentPlan(101, 3), {
    installmentCount: 3,
    installmentCents: 33,
    lastInstallmentCents: 35,
  });
});
