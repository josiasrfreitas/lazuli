import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  expectedOn,
  feesAgreedWith,
  feesToAgree,
  readReceipt,
  withReceipt,
  withoutAgreedFees,
  withoutImported,
  withoutLastReceipt,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { pricesOf } from "../support/ledger-saves.js";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

/** The late fee and the interest typed on a payment, agreed also for the installments to come. */
void after(() => db.$disconnect());

const TODAY = now.toISOString().slice(0, "2026-01-30".length);
/** Two already late, one of them the one that is paid, and two still to come. */
const contract = {
  lines: [
    ["2025-12-31", 25_000],
    ["2026-01-10", 25_000],
    ["2026-02-10", 25_000],
    ["2026-03-10", 25_000],
  ] as [string, number][],
  interestPct: 1,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};
const LATE_FEE = 900;
/** R$ 10,00 for 30 days. */
const INTEREST = 1_000;

type Agreeing = { id: string; from: string | null; lateFee?: number; interest?: number };
function agreed(
  { ledger, charge }: LedgerPage,
  { id, from, lateFee = LATE_FEE, interest = INTEREST }: Agreeing,
): Pick<StudentLedger, "enrollments" | "charges"> {
  const paid = charge(id);
  const expected = expectedOn(accountOf(ledger, paid), TODAY);
  const cents = expected.base + lateFee + interest;
  const reading = readReceipt({
    expected,
    received: cents,
    typedFee: lateFee,
    withoutFees: false,
  });
  assert.deepEqual([expected.days, reading.lateFee, reading.interest], [30, lateFee, interest]);
  const wanted = withReceipt(ledger, {
    charge: paid,
    id: randomUUID(),
    on: TODAY,
    cents,
    method: "PIX",
    reading,
    expected,
    answer: "fee",
    agreeFrom: from,
    apart: { id: randomUUID(), description: "" },
  });
  return {
    enrollments: wanted.enrollments,
    charges: wanted.charges.map((row) => ({ ...row, extended: row.extended ?? null })),
  };
}
const feesOf = (
  { ledger, charge }: LedgerPage,
  ...[id, on]: [id: string, on: string]
): number[] => {
  const { lateFee, interest } = expectedOn(accountOf(ledger, charge(id)), on);
  return [lateFee, interest];
};
const loose = (scene: Scene, installmentId: string): Promise<{ id: string }> =>
  scene.tx.installmentAdjustment.create({
    data: {
      installmentId,
      type: "DISCOUNT",
      amountCents: -4_000,
      reason: "Valor combinado antes",
      effectiveDate: new Date("2026-01-10"),
    },
  });

for (const withLoose of [false, true])
  void test(`what is still to come takes the fees, and it is undone with the receipt${withLoose ? ", with an old discount" : ""}`, () =>
    scenario(contract, async (scene) => {
      const [paid, late, next, last] = scene.ids as [string, string, string, string];
      if (withLoose) await loose(scene, next);
      const page = await ledgerPage(scene);
      const before = structuredClone(page.ledger);
      const lateFees = feesOf(page, late, "2026-02-09");
      const wanted = agreed(page, { id: paid, from: TODAY });
      await page.save(wanted);
      assert.deepEqual(
        pricesOf(page.ledger),
        pricesOf({ ...wanted, timelines: page.ledger.timelines }),
      );
      // With the old discount its interest is another, so it was agreed apart.
      assert.deepEqual(
        feesOf(page, next, "2026-03-12"),
        withLoose ? [0, 210] : [LATE_FEE, INTEREST],
      );
      assert.deepEqual(feesOf(page, last, "2026-04-09"), [LATE_FEE, INTEREST]);
      assert.deepEqual(feesOf(page, late, "2026-02-09"), lateFees);
      assert.deepEqual(page.ledger.enrollments, before.enrollments);
      const after = structuredClone(page.ledger.charges);

      const { id: changeId } = page.ledger.changes.at(-1)!;
      await page.revert(changeId);
      assert.deepEqual(page.ledger.charges, before.charges);
      assert.deepEqual(pricesOf(page.ledger), pricesOf(before));
      const rows = await scene.tx.installment.findMany({
        where: { id: { in: scene.ids } },
        select: { agreedTerms: true },
      });
      assert.ok(rows.every(({ agreedTerms }) => agreedTerms === null));
      await page.revert(changeId);
      assert.deepEqual(page.ledger.charges, after);
    }));

void test("without choosing it nothing else changes", () =>
  scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [paid, ...others] = scene.ids as [string, ...string[]];
    const before = others.map((id) => page.charge(id));
    await page.save(agreed(page, { id: paid, from: null }));
    assert.deepEqual(
      others.map((id) => page.charge(id)),
      before,
    );
  }));

void test("one with money in or with more time keeps what it has", () =>
  scenario(contract, async (scene) => {
    const [paid, late, next, last] = scene.ids as [string, string, string, string];
    const page = await ledgerPage(scene);
    await page.receive({ id: next, on: TODAY, cents: 5_000, answer: "open" });
    const kept = page.charge(next);
    await page.save(agreed(page, { id: paid, from: TODAY }));
    assert.deepEqual(page.charge(next), kept);
    assert.deepEqual(feesOf(page, last, "2026-04-09"), [LATE_FEE, INTEREST]);
    // Typed again on another one, there is nothing new to agree for those that already have it.
    const other = page.charge(late);
    assert.equal(
      feesToAgree(page.ledger, {
        charge: other,
        reading: { lateFee: LATE_FEE, interest: INTEREST },
        expected: expectedOn(accountOf(page.ledger, other), "2026-02-09"),
        from: TODAY,
      }),
      null,
    );
  }));

/** 2% a month; one was negotiated to R$ 400,00 without late fee, and another is R$ 300,00. */
const mixed = {
  lines: [
    ["2025-12-31", 50_000],
    ["2026-02-10", 50_000],
    ["2026-03-10", 40_000],
    ["2026-04-10", 30_000],
    ["2026-05-10", 50_000],
  ] as [string, number][],
  interestPct: 2,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};

void test("another price or other fees keep theirs, and interest nobody agreed on is not touched", () =>
  scenario(mixed, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { monthlyAmountCents: 50_000, fixedLateFeeCents: 500 },
    });
    const page = await ledgerPage(scene);
    const ids = scene.ids as [string, string, string, string, string];
    const [paid, same, negotiated, cheaper, last] = ids;
    await page.change(negotiated, { own: { lateFee: 0, interest: 800 } });
    const before = [negotiated, cheaper].map((id) => page.charge(id));
    // R$ 659,00: a late fee of R$ 9,00, and interest too high for a month.
    await page.save(agreed(page, { id: paid, from: TODAY, lateFee: 900, interest: 15_000 }));
    assert.equal(page.charge(paid).receipts[0]?.cents, 65_900);
    for (const id of [same, last]) assert.deepEqual(page.charge(id).own, { lateFee: 900 });
    assert.deepEqual(
      [negotiated, cheaper].map((id) => page.charge(id)),
      before,
    );
    assert.deepEqual(feesOf(page, negotiated, "2026-04-09"), [0, 800]);
    assert.deepEqual(feesOf(page, cheaper, "2026-05-10"), [500, 600]);
    assert.deepEqual(feesOf(page, same, "2026-03-12"), [900, 1_000]);
  }));

void test("the rate of the interest stays exact when only the late fee is agreed", () =>
  scenario({ ...contract, interestPct: 3.33 }, async (scene) => {
    const page = await ledgerPage(scene);
    const [paid, , next] = scene.ids as [string, string, string];
    // Over 47 days, a rate worked out again from the cents would be one cent more.
    const interest = feesOf(page, next, "2026-03-29")[1];
    await page.save(agreed(page, { id: paid, from: TODAY, interest: 15_000 }));
    assert.deepEqual(feesOf(page, next, "2026-03-29"), [LATE_FEE, interest]);
    const { agreedTerms } = await scene.tx.installment.findUniqueOrThrow({ where: { id: next } });
    assert.deepEqual(agreedTerms, {
      interestRatePctMonthly: 3.33,
      punctualityDiscountPct: 10,
      fixedLateFeeCents: LATE_FEE,
    });
  }));

void test("back to the fees of the contract, those with fees of their own follow it again", () =>
  scenario(contract, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { monthlyAmountCents: 25_000 },
    });
    const page = await ledgerPage(scene);
    const [paid, , next] = scene.ids as [string, string, string];
    const own = { lateFee: 500, interest: INTEREST };
    for (const id of [paid, next]) await page.change(id, { own });
    await page.save(agreed(page, { id: paid, from: TODAY, lateFee: 0, interest: 250 }));
    assert.deepEqual(page.charge(next).own, {});
    assert.deepEqual(feesOf(page, next, "2026-03-12"), [0, 250]);
    await page.save(wrongReceipt(page, paid));
    assert.deepEqual(page.charge(next).own, own);
  }));

void test("what is agreed is no entry on the installments, neither correction nor discount", () =>
  scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [paid, , ...next] = scene.ids as [string, string, ...string[]];
    await page.save(agreed(page, { id: paid, from: TODAY }));
    const where = { installmentId: { in: next } };
    assert.equal(await scene.tx.installmentAdjustment.count({ where }), 0);
    // The receipt has its own entry, for the interest of the contract that the typed one replaced.
    const own = await scene.tx.installmentAdjustment.findMany({
      where: { installmentId: { in: scene.ids }, type: { in: ["CORRECTION", "DISCOUNT"] } },
      select: { installmentId: true, role: true },
    });
    assert.deepEqual(own, [{ installmentId: paid, role: "RECEIPT_REPLACED_INTEREST" }]);
  }));

void test("agreed from a page that is no longer the last one, nothing is saved", () =>
  scenario(contract, async (scene) => {
    const [first, second] = [await ledgerPage(scene), await ledgerPage(scene)];
    const [paid, , next] = scene.ids as [string, string, string];
    await first.change(next, { due: "2026-02-20" });
    const moved = first.charge(next);
    await assert.rejects(second.save(agreed(second, { id: paid, from: TODAY })), {
      code: "CONFLICT",
    });
    await first.reload();
    assert.deepEqual(first.charge(next), moved);
    assert.deepEqual(first.charge(paid).receipts, []);
  }));

/** What the page saves for a receipt that was a mistake. */
function wrongReceipt(
  { ledger, charge }: LedgerPage,
  id: string,
): Pick<StudentLedger, "enrollments" | "charges"> {
  const receiptId = charge(id).receipts.at(-1)?.id;
  const { enrollments, charges } = withoutAgreedFees(
    withoutImported(withoutLastReceipt(ledger, id), ledger),
    feesAgreedWith(ledger, { chargeId: id, receiptId }),
  );
  return { enrollments, charges };
}

void test("a receipt that was a mistake takes its agreement with it, and undoing brings both", () =>
  scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [paid] = scene.ids as [string];
    const before = structuredClone(page.ledger);
    await page.save(agreed(page, { id: paid, from: TODAY }));
    const after = structuredClone(page.ledger.charges);
    for (let turn = 0; turn < 2; turn += 1) {
      await page.save(wrongReceipt(page, paid));
      assert.deepEqual(page.ledger.charges, before.charges);
      assert.deepEqual(pricesOf(page.ledger), pricesOf(before));
      await page.revert(page.ledger.changes.at(-1)!.id);
      assert.deepEqual(page.ledger.charges, after);
    }
  }));

void test("one changed since then keeps what it has, also after the receipt was corrected", () =>
  scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [paid, , next, last] = scene.ids as [string, string, string, string];
    await page.save(agreed(page, { id: paid, from: TODAY }));
    const receipts = page.charge(paid).receipts.map((row) => ({ ...row, method: null }));
    await page.change(paid, { receipts });
    await page.change(next, { due: "2026-02-20" });
    const moved = page.charge(next);
    const { back, kept } = feesAgreedWith(page.ledger, {
      chargeId: paid,
      receiptId: receipts[0]!.id,
    });
    assert.deepEqual([back.map(({ id }) => id), kept.map(({ id }) => id)], [[last], [next]]);
    await page.save(wrongReceipt(page, paid));
    assert.deepEqual(page.charge(next), moved);
    assert.deepEqual(feesOf(page, next, "2026-03-22"), [LATE_FEE, INTEREST]);
    assert.deepEqual(feesOf(page, last, "2026-04-09"), [0, 250]);
    assert.deepEqual(page.charge(paid).receipts, []);
  }));
