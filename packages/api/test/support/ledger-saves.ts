import assert from "node:assert/strict";
import { accountOf, expectedOn, type LedgerFacts } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import type { LedgerPage } from "./ledger-scenario.js";

const LATER = ["2026-01-30", "2026-02-10", "2026-03-31", "2026-07-15"];

export const pricesOf = (ledger: LedgerFacts): object[] =>
  ledger.charges
    .map((row) => ({
      id: row.id,
      prices: LATER.map((on) => {
        const { base, punctual, lateFee, interest, total } = expectedOn(accountOf(ledger, row), on);
        return [base, punctual, lateFee, interest, total];
      }),
    }))
    .toSorted((left, right) => left.id.localeCompare(right.id));

const factsOf = ({ charges, enrollments, balances }: StudentLedger): object => ({
  charges: charges.toSorted((left, right) => left.id.localeCompare(right.id)),
  enrollments,
  balances,
});

type Extra = Parameters<LedgerPage["save"]>[1];
/** Saved as it was previewed, on any later day too; undone and redone to the cent. */
export async function assertSaves(
  page: LedgerPage,
  { extra, ...preview }: LedgerFacts & { extra?: Extra },
): Promise<void> {
  const before = page.ledger;
  const charges = preview.charges.map((row) => ({ ...row, extended: row.extended ?? null }));
  await page.save({ enrollments: preview.enrollments, charges }, extra);
  const saved = page.ledger;
  assert.deepEqual(pricesOf(saved), pricesOf(preview));
  await page.revert(saved.changes.at(-1)!.id);
  assert.deepEqual(factsOf(page.ledger), factsOf(before));
  assert.deepEqual(pricesOf(page.ledger), pricesOf(before));
  await page.revert(saved.changes.at(-1)!.id);
  assert.deepEqual(factsOf(page.ledger), factsOf(saved));
  assert.deepEqual(pricesOf(page.ledger), pricesOf(saved));
}
