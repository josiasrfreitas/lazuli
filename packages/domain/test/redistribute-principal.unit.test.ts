import assert from "node:assert/strict";
import { test } from "node:test";
import { redistributePrincipal } from "../src/redistribute-principal.js";

const dates = ["2026-03-01", "2026-01-12", "2026-02-27"].map((dueDate) => ({ dueDate }));

void test("keeps arbitrary dates in input order and puts spare cents on the last line", () => {
  assert.deepEqual(redistributePrincipal(101, dates), [
    { dueDate: "2026-03-01", amountCents: 33 },
    { dueDate: "2026-01-12", amountCents: 33 },
    { dueDate: "2026-02-27", amountCents: 35 },
  ]);
});

void test("reserves explicit amounts before splitting the balance", () => {
  const fixed = { dueDate: "2026-05-12", amountCents: 10 };
  assert.deepEqual(
    redistributePrincipal(111, [...dates, fixed]).map((line) => line.amountCents),
    [33, 33, 35, 10],
  );
  assert.deepEqual(redistributePrincipal(10, [fixed]), [fixed]);
});

void test("rejects inconsistent totals, fractional cents and zero installments", () => {
  assert.throws(() => redistributePrincipal(1, []), /vencimento/);
  assert.throws(() => redistributePrincipal(2, dates), /centavo/);
  assert.throws(() => redistributePrincipal(2.5, dates), /total/);
});
for (const amountCents of [0, 1.5, -1, 5, 15]) {
  void test(`rejects an invalid fixed amount of ${amountCents} for a total of 10`, () => {
    assert.throws(
      () => redistributePrincipal(10, [{ dueDate: "2026-01-01", amountCents }]),
      /centavo/,
    );
  });
}
