import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_TERMS, addMonths } from "@lazuli/domain/student-ledger";
import {
  followingRows,
  isUneven,
  namesIn,
  recounted,
  toMonthly,
  toTotal,
  totalOf,
  withTotal,
} from "~/features/students/finance/sheet-price";
import { blockedBy } from "~/features/students/finance/sheet-save";
import {
  NOT_ASKED,
  addedInstallment,
  asFree,
  blank,
  enrollmentFrom,
  onDueReceipt,
  patched,
  removed,
  sheetTotals,
  tuitionIn,
  withAgreement,
  withAmount,
  type SheetState,
} from "~/features/students/finance/sheet-state";
import { linesOf } from "~/features/students/finance/sheet-total";
import { changeLines, nameOf } from "~/features/students/finance/texts";
import { initialSheet } from "~/features/students/finance/sheet-initial";

const TODAY = "2026-12-28";
const TERMS = { ...NO_TERMS, lateFee: 500, punctuality: 2_500 };
function sheet(count: number, monthly: number | null = 25_000): SheetState {
  const id = crypto.randomUUID();
  const first = "2027-01-10";
  return {
    ...NOT_ASKED,
    id,
    contractId: crypto.randomUUID(),
    today: TODAY,
    classes: [],
    agreed: true,
    monthly,
    start: "",
    end: "",
    first,
    terms: TERMS,
    rows: Array.from({ length: count }, (_item, index) =>
      blank({
        enrollmentId: id,
        kind: "TUITION",
        due: addMonths(first, index),
        cents: monthly ?? 0,
        today: TODAY,
      }),
    ),
    loose: [],
    previous: "keep",
    risk: false,
  };
}
const cents = (state: SheetState): number[] => tuitionIn(state.rows).map((row) => row.cents);
const typed = (state: SheetState, [at, amount]: [at: number, amount: number]): SheetState =>
  followingRows(patched(state, { id: tuitionIn(state.rows)[at]!.id, cents: amount }));
const fresh = { fixing: false };

void test("the same amount every month stays monthly, and nothing marks it", () => {
  const state = followingRows(addedInstallment(sheet(12)));
  assert.equal(state.byTotal, false);
  assert.equal("byTotal" in enrollmentFrom(state), false);
  assert.equal(linesOf(sheetTotals(state))[0]![0], "13 mensalidades");
});

void test("one other amount at the right makes the left the total, and undoing it goes back", () => {
  const uneven = typed(sheet(3, 30_000), [0, 40_000]);
  assert.equal(uneven.byTotal, true);
  assert.equal(totalOf(uneven), 100_000);
  assert.equal(uneven.monthly, 33_333);
  assert.equal(enrollmentFrom(uneven).byTotal, true);
  assert.deepEqual(uneven.terms, TERMS);
  assert.equal(linesOf(sheetTotals(uneven))[0]![0], "3 parcelas");
  const more = followingRows(addedInstallment(uneven));
  assert.deepEqual(cents(more), [40_000, 30_000, 30_000, 30_000]);
  assert.equal(totalOf(more), 130_000);
  const back = typed(uneven, [0, 30_000]);
  assert.equal(back.byTotal, false);
  assert.equal(back.monthly, 30_000);
  const without = followingRows(
    removed(uneven, { id: tuitionIn(uneven.rows)[0]!.id, fixing: false }),
  );
  assert.equal(without.byTotal, false);
  assert.equal(without.monthly, 30_000);
});

void test("the total is divided in equal parts, with the cents left over in the last", () => {
  const state = withTotal(toTotal(sheet(3)), { total: 100_000, ...fresh })!;
  assert.deepEqual(cents(state), [33_333, 33_333, 33_334]);
  assert.equal(isUneven(state), false);
  assert.equal(isUneven(typed(state, [0, 33_334])), true);
  assert.equal(state.monthly, 33_333);
  const seven = recounted(state, { first: state.first, count: 7, ...fresh });
  assert.deepEqual(cents(seven), [...Array.from({ length: 6 }, () => 14_285), 14_290]);
  assert.equal(totalOf(seven), 100_000);
  for (const count of [1, 60]) {
    const other = recounted(state, { first: state.first, count, ...fresh });
    assert.equal(cents(other).length, count);
    assert.equal(totalOf(other), 100_000);
  }
  assert.equal(
    totalOf(
      recounted(recounted(seven, { first: seven.first, count: 0, ...fresh }), {
        first: seven.first,
        count: 7,
        ...fresh,
      }),
    ),
    99_995,
  );
});

void test("a single installment with another amount is also a total", () => {
  const one = typed(sheet(1), [0, 90_000]);
  assert.equal(one.byTotal, true);
  assert.equal(totalOf(one), 90_000);
  assert.equal(one.monthly, 90_000);
});

void test("back to the month every installment is the same, with the amount from before", () => {
  const uneven = typed(sheet(3), [1, 40_000]);
  assert.deepEqual(cents(toMonthly(uneven, fresh)), [25_000, 25_000, 25_000]);
  const total = withTotal(uneven, { total: 90_000, ...fresh })!;
  assert.equal(isUneven(total), false);
  const monthly = toMonthly(total, fresh);
  assert.deepEqual([monthly.byTotal, monthly.monthly], [false, 30_000]);
  assert.deepEqual(cents(monthly), [30_000, 30_000, 30_000]);
});

void test("what came in on record is not divided again, and a total below it does not fit", () => {
  const plain = sheet(3, 30_000);
  const [first] = tuitionIn(plain.rows);
  const paid = toTotal(patched(plain, { id: first!.id, receipts: [onDueReceipt(first!, plain)] }));
  const fixing = { fixing: true };
  assert.deepEqual(
    cents(withTotal(paid, { total: 100_001, ...fixing })!),
    [30_000, 35_000, 35_001],
  );
  assert.equal(withTotal(paid, { total: 30_000, ...fixing }), null);
  assert.deepEqual(cents(withTotal(paid, { total: 60_000, ...fresh })!), [20_000, 20_000, 20_000]);
});

void test("books, fee and loose charges are never in the total", () => {
  const state = sheet(3, 30_000);
  const book = blank({
    enrollmentId: state.id,
    kind: "MATERIAL",
    due: state.first,
    cents: 41_000,
    today: TODAY,
  });
  const next = withTotal(toTotal({ ...state, rows: [...state.rows, book] }), {
    total: 60_000,
    ...fresh,
  })!;
  assert.equal(totalOf(next), 60_000);
  assert.equal(next.rows.find(({ id }) => id === book.id)?.cents, 41_000);
});

void test("a total cannot be saved without an amount in every installment", () => {
  const empty = withTotal(toTotal(sheet(3)), { total: 0, ...fresh })!;
  assert.equal(blockedBy(empty), "total");
  assert.equal(blockedBy(typed(sheet(3), [2, 0])), "amounts");
  assert.equal(blockedBy(typed(sheet(3), [2, 2_000])), "discount");
});

void test("without a contract or with a full scholarship there is no total", () => {
  const total = toTotal(sheet(3));
  assert.equal(asFree(total).byTotal, false);
  assert.equal(withAgreement(total, { agreed: false, fixing: false }).byTotal, false);
});

void test("the monthly field keeps working as it always did", () => {
  assert.deepEqual(
    cents(withAmount(sheet(3), { monthly: 31_000, ...fresh })),
    [31_000, 31_000, 31_000],
  );
});

void test("the renewal goes on by the total, with the same installments", () => {
  const state = typed(sheet(3, 30_000), [0, 40_000]);
  const ledger = {
    enrollments: [enrollmentFrom(state)],
    charges: state.rows,
    details: { contracts: {} },
  };
  const target = { mode: "renew", enrollmentId: state.id } as const;
  const next = initialSheet(ledger, { target, today: TODAY });
  assert.equal(next.byTotal, true);
  assert.deepEqual(cents(next), [40_000, 30_000, 30_000]);
  assert.equal(tuitionIn(next.rows)[0]!.due, "2027-04-10");
  const { byTotal: _none, ...monthly } = enrollmentFrom(state);
  const before = initialSheet({ ...ledger, enrollments: [monthly] }, { target, today: TODAY });
  assert.equal(before.byTotal, false);
});

void test("the list and the history say installment and total, only for that enrollment", () => {
  const state = typed(sheet(3, 30_000), [0, 40_000]);
  const [row] = tuitionIn(state.rows);
  assert.equal(nameOf(row!, namesIn(state)), "Parcela");
  assert.equal(nameOf(row!, namesIn(sheet(3))), "Mensalidade");
  const change = (made: SheetState): Parameters<typeof changeLines>[0] => ({
    id: "change",
    at: `${TODAY}T12:00:00.000Z`,
    text: "",
    undone: false,
    enrollments: [{ id: made.id, before: null, after: enrollmentFrom(made) }],
    charges: made.rows.map((charge) => ({ id: charge.id, before: null, after: charge })),
  });
  const naming = { classes: [], semesters: [], details: { semesters: {} } };
  const texts = changeLines(change(state), naming).map(({ text, label }) =>
    (text ?? label).replaceAll("\u00A0", " "),
  );
  assert.ok(texts.includes("Valor total: R$ 1.000,00 em 3 parcelas"), texts.join("\n"));
  assert.ok(texts.some((text) => text.startsWith("2 parcelas de R$ 300,00")));
  assert.ok(!texts.some((text) => /mensalidade/iu.test(text)));
  const monthly = changeLines(change(sheet(3)), naming).map(({ text }) =>
    (text ?? "").replaceAll("\u00A0", " "),
  );
  assert.ok(monthly.some((text) => text.startsWith("3 mensalidades de R$ 250,00")));
});
