import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addCalendarMonths,
  previewMonthlyContract,
  priceAfterDiscountCents,
  punctualityDiscountOnPayment,
  shortenedDueDay,
} from "../src/monthly-contract.js";

const TERM_MONTHS = 12;
const EXPECTED_PRINCIPAL_CENTS = 300_000;
const EXPECTED_ON_TIME_CENTS = 20_000;
const JANUARY_31 = "2026-01-31";
const MARCH_31 = "2026-03-31";
const ROUNDING_AMOUNT_CENTS = 101;
const ROUNDING_DISCOUNT_PCT = 50;
const EXPECTED_ROUNDED_CENTS = 51;

void describe("monthly contract", () => {
  void it("earns punctuality only when cumulative receipts reach the on-time price by the due date", () => {
    const base = {
      nominalCents: 25_000,
      discountPct: 8,
      dueDate: "2026-03-31",
      effectiveDate: "2026-03-31",
    };
    assert.equal(punctualityDiscountOnPayment({ ...base, paidCents: 0, incomingCents: 10_000 }), 0);
    assert.equal(
      punctualityDiscountOnPayment({ ...base, paidCents: 10_000, incomingCents: 13_000 }),
      2000,
    );
    assert.equal(
      punctualityDiscountOnPayment({
        ...base,
        paidCents: 10_000,
        incomingCents: 13_000,
        effectiveDate: "2026-04-01",
      }),
      0,
    );
    assert.equal(
      punctualityDiscountOnPayment({ ...base, paidCents: 24_000, incomingCents: 1000 }),
      0,
    );
  });
  void it("ends a twelve-month term on the same calendar day and preserves the nominal total", () => {
    const preview = previewMonthlyContract({
      startsOn: "2026-03-15",
      durationMonths: TERM_MONTHS,
      firstDueDate: MARCH_31,
      monthlyAmountCents: 25_000,
      tuitionCeilingCents: 25_000,
      maximumDiscountPct: 20,
      punctualityDiscountPct: 20,
    });
    assert.equal(preview.endsOn, "2027-03-15");
    assert.equal(preview.principalAmountCents, EXPECTED_PRINCIPAL_CENTS);
    assert.equal(preview.installments.length, TERM_MONTHS);
    assert.equal(
      preview.installments.reduce((sum, row) => sum + row.amountCents, 0),
      EXPECTED_PRINCIPAL_CENTS,
    );
    assert.equal(preview.onTimeMonthlyCents, EXPECTED_ON_TIME_CENTS);
  });

  void it("clamps a missing day then returns to the original day", () => {
    assert.equal(addCalendarMonths(JANUARY_31, 1), "2026-02-28");
    assert.equal(addCalendarMonths(JANUARY_31, 2), MARCH_31);
    assert.equal(addCalendarMonths("2028-01-31", 1), "2028-02-29");
    assert.equal(addCalendarMonths("2026-01-05", 1), "2026-02-05");
  });

  void it("warns only below the exact floor for a fractional discount", () => {
    const terms = {
      startsOn: "2026-03-15",
      durationMonths: 1,
      firstDueDate: MARCH_31,
      tuitionCeilingCents: 235_000,
      maximumDiscountPct: 8.04,
      punctualityDiscountPct: 0,
    };
    const atFloor = previewMonthlyContract({ ...terms, monthlyAmountCents: 216_106 });
    const below = previewMonthlyContract({ ...terms, monthlyAmountCents: 216_105 });
    assert.equal(atFloor.floorCents, 216_106);
    assert.deepEqual(atFloor.warnings, []);
    assert.deepEqual(
      below.warnings.map((warning) => warning.code),
      ["BELOW_DISCOUNT_FLOOR"],
    );
  });

  void it("applies the negotiation floor without capping the agreed price", () => {
    assert.equal(
      priceAfterDiscountCents(ROUNDING_AMOUNT_CENTS, ROUNDING_DISCOUNT_PCT),
      EXPECTED_ROUNDED_CENTS,
    );
    const terms = {
      startsOn: "2026-03-15",
      durationMonths: 1,
      firstDueDate: MARCH_31,
      monthlyAmountCents: 20_000,
      tuitionCeilingCents: 25_000,
      maximumDiscountPct: 20,
      punctualityDiscountPct: 8,
    };
    const preview = previewMonthlyContract(terms);
    assert.equal(preview.floorCents, 20_000);
    assert.equal(preview.onTimeMonthlyCents, 18_400);
    assert.deepEqual(preview.warnings, []);
    const codes = (bookDueDates: string[]): string[] =>
      previewMonthlyContract({ ...terms, bookDueDates }).warnings.map((warning) => warning.code);
    assert.deepEqual(codes(["2026-03-15", "2026-04-15"]), []);
    assert.deepEqual(codes(["2026-03-14"]), ["BOOK_DUE_OUTSIDE_TERM"]);
    assert.deepEqual(codes(["2026-04-16"]), ["BOOK_DUE_OUTSIDE_TERM"]);
    const below = previewMonthlyContract({ ...terms, monthlyAmountCents: 19_999 });
    assert.equal(below.chargedMonthlyCents, 19_999);
    assert.deepEqual(
      below.warnings.map((warning) => warning.code),
      ["BELOW_DISCOUNT_FLOOR"],
    );
    const above = previewMonthlyContract({ ...terms, monthlyAmountCents: 25_001 });
    assert.equal(above.chargedMonthlyCents, 25_001);
    assert.deepEqual(
      above.warnings.map((warning) => warning.code),
      ["ABOVE_PRICE_CEILING"],
    );
  });
});

void describe("special contract installments", () => {
  const terms = {
    startsOn: "2026-01-31",
    durationMonths: 12,
    firstDueDate: "2026-01-31",
    monthlyAmountCents: 25_000,
    tuitionCeilingCents: 25_000,
    maximumDiscountPct: 20,
    punctualityDiscountPct: 20,
  };
  void it("distributes the same agreement across fewer monthly charges", () => {
    const preview = previewMonthlyContract({ ...terms, installmentCount: 3 });
    assert.equal(preview.principalAmountCents, 300_000);
    assert.equal(preview.endsOn, "2027-01-31");
    assert.deepEqual(preview.installments, [
      { sequenceNumber: 1, amountCents: 100_000, dueDate: "2026-01-31" },
      { sequenceNumber: 2, amountCents: 100_000, dueDate: "2026-02-28" },
      { sequenceNumber: 3, amountCents: 100_000, dueDate: "2026-03-31" },
    ]);
    assert.equal(preview.onTimeMonthlyCents, 20_000);
  });
  void it("puts the entire cent remainder in the final installment", () => {
    const preview = previewMonthlyContract({ ...terms, durationMonths: 4, installmentCount: 3 });
    assert.deepEqual(
      preview.installments.map((row) => row.amountCents),
      [33333, 33333, 33334],
    );
    assert.equal(
      preview.installments.reduce((sum, row) => sum + row.amountCents, 0),
      100_000,
    );
    assert.equal(preview.endsOn, "2026-05-31");
  });
  void it("accepts one charge and the full duration without changing the principal", () => {
    assert.deepEqual(previewMonthlyContract({ ...terms, installmentCount: 1 }).installments, [
      { sequenceNumber: 1, amountCents: 300_000, dueDate: "2026-01-31" },
    ]);
    assert.deepEqual(
      previewMonthlyContract({ ...terms, installmentCount: 12 }),
      previewMonthlyContract(terms),
    );
  });
  void it("bounds the principal and a single charge to the database integer range", () => {
    const accepted = previewMonthlyContract({
      ...terms,
      durationMonths: 3,
      installmentCount: 1,
      monthlyAmountCents: 715_827_882,
      tuitionCeilingCents: 715_827_882,
    });
    assert.equal(accepted.principalAmountCents, 2_147_483_646);
    assert.equal(accepted.installments[0]?.amountCents, 2_147_483_646);
    assert.throws(
      () =>
        previewMonthlyContract({
          ...terms,
          durationMonths: 4,
          installmentCount: 1,
          monthlyAmountCents: 536_870_912,
          tuitionCeilingCents: 536_870_912,
        }),
      /total do contrato/,
    );
    const oneMonth = {
      ...terms,
      durationMonths: 1,
      installmentCount: 1,
      maximumDiscountPct: 0,
      punctualityDiscountPct: 0,
    };
    assert.equal(
      previewMonthlyContract({
        ...oneMonth,
        monthlyAmountCents: 1,
        tuitionCeilingCents: 1,
      }).principalAmountCents,
      1,
    );
    assert.equal(
      previewMonthlyContract({
        ...oneMonth,
        monthlyAmountCents: 2_147_483_647,
        tuitionCeilingCents: 2_147_483_647,
      }).principalAmountCents,
      2_147_483_647,
    );
    assert.throws(
      () =>
        previewMonthlyContract({
          ...oneMonth,
          monthlyAmountCents: 0,
          tuitionCeilingCents: 0,
        }),
      /total do contrato/,
    );
    assert.throws(
      () =>
        previewMonthlyContract({
          ...oneMonth,
          monthlyAmountCents: 1.5,
          tuitionCeilingCents: 1.5,
        }),
      /total do contrato/,
    );
  });
  void it("warns about more installments than months and still splits the whole principal", () => {
    const preview = previewMonthlyContract({ ...terms, installmentCount: 13 });
    assert.deepEqual(
      preview.warnings.map((warning) => warning.code),
      ["INSTALLMENTS_EXCEED_DURATION"],
    );
    assert.equal(preview.installments.length, 13);
    assert.equal(preview.installments.at(-1)?.dueDate, "2027-01-31");
    assert.equal(
      preview.installments.reduce((sum, row) => sum + row.amountCents, 0),
      300_000,
    );
  });
  void it("goes back to the agreed day after a month too short for it", () => {
    const { installments } = previewMonthlyContract({
      ...terms,
      startsOn: "2027-02-01",
      firstDueDate: "2027-02-28",
      dueDay: 31,
    });
    assert.deepEqual(
      installments.slice(0, 4).map((row) => row.dueDate),
      ["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"],
    );
    assert.equal(installments.at(-1)?.dueDate, "2028-01-31");
  });
  void it("keeps the agreed day only when the first due date is the end of a shorter month", () => {
    assert.equal(shortenedDueDay("2027-02-28", 31), 31);
    assert.equal(shortenedDueDay("2027-04-30", 31), 31);
    assert.equal(shortenedDueDay("2027-02-27", 31), undefined);
    assert.equal(shortenedDueDay("2027-03-31", 31), undefined);
    assert.equal(shortenedDueDay("2027-02-28", 10), undefined);
  });
  void it("refuses installments that would be worth less than one cent", () => {
    assert.throws(
      () =>
        previewMonthlyContract({
          ...terms,
          durationMonths: 1,
          monthlyAmountCents: 2,
          installmentCount: 3,
        }),
      /um centavo/,
    );
  });
  for (const count of [0, -1, 1.5, 121, Number.NaN, Number.POSITIVE_INFINITY]) {
    void it(`rejects an invalid installment count of ${count}`, () => {
      assert.throws(
        () => previewMonthlyContract({ ...terms, installmentCount: count }),
        /quantidade inteira/,
      );
    });
  }
});
