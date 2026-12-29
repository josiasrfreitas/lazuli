import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { quoteSettlement, settlementKnownOn } from "@lazuli/domain";
import {
  accountOf,
  givenBack,
  hasLaterFacts,
  readReceipt,
  receivableOn,
  withReceipt,
  withoutLastReceipt,
  type LedgerFacts,
  type ReceiptAnswer,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { ledgerPage, type LedgerPage } from "./ledger-scenario.js";
import { scenario, type Scene } from "./restructure-scenario.js";

/**
 * What happens to a receipt after it is saved, worked out by the functions the finance page calls
 * and not by the server's own preview, so the two can never drift apart without a failure here.
 */
export const TODAY = "2026-01-30";
const DAYS = ["2026-01-20", TODAY];
const QUOTED = [TODAY, "2026-02-10", "2026-04-15"];

export type Next = LedgerFacts;
export type Money = {
  on: string;
  cents?: number;
  fee?: number;
  interest?: number;
  withoutFees?: true;
  answer?: ReceiptAnswer;
};
type Expected = ReturnType<typeof receivableOn>["expected"];
/** What the panel suggests, with the late fee and the interest typed in it. */
function suggested(expected: Expected, { fee, interest }: Money): number {
  if (fee === undefined && interest === undefined) return expected.total;
  return expected.base + (fee ?? 0) + (interest ?? 0);
}
/** As the page asks it: only what is let go of the charge itself has a name. */
const named = (isShort: boolean, answer: ReceiptAnswer | null): { forgivenTitle?: string } =>
  isShort && answer === "forgive" ? { forgivenTitle: "Acerto de teste" } : {};
/** The panel for receiving, over the ledger or over what a correction starts from. */
export function received(from: Next, input: Money & { id: string; receiptId?: string }): Next {
  const { id, on, fee, interest, withoutFees = false } = input;
  const charge = from.charges.find((row) => row.id === id)!;
  const { expected, refusal } = receivableOn(accountOf(from, charge), on);
  assert.equal(refusal, null);
  const typed = fee !== undefined || interest !== undefined;
  const cents = input.cents ?? suggested(expected, input);
  const reading = readReceipt({ expected, received: cents, typedFee: fee ?? null, withoutFees });
  const answer =
    input.answer ?? (reading.extra > 0 && typed ? "fee" : (reading.answers[0] ?? null));
  const next = withReceipt(from, {
    charge,
    id: input.receiptId ?? randomUUID(),
    on,
    cents,
    method: "PIX",
    ...named(reading.case === "short", answer),
    reading,
    expected,
    answer,
    agreeFrom: null,
    apart: { id: randomUUID(), description: "Multa e juros" },
  });
  assert.notEqual(next, from, "the page refused the receipt");
  return next;
}

export type Extra = Parameters<LedgerPage["save"]>[1];
type Deed = { next: Next; extra?: Extra } | null;
export const asFacts = ({ enrollments, charges }: Next): Parameters<LedgerPage["save"]>[0] => ({
  enrollments,
  charges: charges.map((row) => ({ ...row, extended: row.extended ?? null })),
});
const told = (ledger: Next, id: string): object => ({
  charge: { ...ledger.charges.find((row) => row.id === id)!, own: null },
  prices: QUOTED.map((on) => {
    const { history } = accountOf(
      ledger,
      ledger.charges.find((row) => row.id === id)!,
    );
    return quoteSettlement(settlementKnownOn(history, on)).settlementCents;
  }),
});
const plain = ({ charges, enrollments, balances }: StudentLedger): object => ({
  charges,
  enrollments,
  balances,
});

/** Saved as the page shows it, undone, done again and undone, so the next deed starts the same. */
export async function assertDeed(
  page: LedgerPage,
  { id, next, extra }: { id: string; next: Next; extra?: Extra },
): Promise<void> {
  const before = page.ledger;
  await page.save(asFacts(next), extra);
  const saved = page.ledger;
  assert.deepEqual(told(saved, id), told({ ...next, charges: asFacts(next).charges }, id));
  const change = saved.changes.at(-1)!.id;
  assert.deepEqual(plain(await page.revert(change)), plain(before));
  assert.deepEqual(plain(await page.revert(change)), plain(saved));
  assert.deepEqual(plain(await page.revert(change)), plain(before));
}

/** The page's button for money given back. */
export function refunded(
  ledger: StudentLedger,
  { id, cents }: { id: string; cents: number },
): Deed {
  const last = ledger.charges.find((row) => row.id === id)!.receipts.at(-1)!;
  if (cents > last.cents) return null;
  const next = givenBack<LedgerFacts>(ledger, { chargeId: id, on: TODAY, cents });
  // A part that does not cover the credit already given has no button.
  if (next === ledger) return null;
  const refunds = [{ receiptId: last.id, on: TODAY, method: "PIX", cents }];
  return { next, extra: { refunds } };
}

export type Kind = {
  name: string;
  charge: "late" | "soon";
  money: Omit<Money, "on">;
  /** Partly paid ten days before. */
  earlier?: number;
  corrections: Omit<Money, "on">[];
};

export const contract = {
  lines: [
    ["2025-12-31", 30_000],
    ["2026-01-31", 30_000],
    ["2026-02-28", 30_000],
    ["2026-03-31", 30_000],
  ] as [string, number][],
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};

/** Received by mistake and taken back, twice. */
async function mistaken(page: LedgerPage, id: string): Promise<void> {
  for (const cents of [15_000, undefined]) {
    await page.save(asFacts(received(page.ledger, { id, on: TODAY, ...(cents && { cents }) })));
    await page.save(asFacts(withoutLastReceipt<LedgerFacts>(page.ledger, id)));
  }
}

async function open(
  scene: Scene,
  input: { kind: Kind; mistakes: boolean },
): Promise<[LedgerPage, string]> {
  await scene.tx.contract.update({
    where: { id: scene.contractId },
    data: { monthlyAmountCents: 30_000 },
  });
  const page = await ledgerPage(scene);
  const [late, soon] = scene.ids as [string, string];
  const id = input.kind.charge === "late" ? late : soon;
  if (input.mistakes) await mistaken(page, id);
  const { earlier } = input.kind;
  if (earlier)
    await page.save(asFacts(received(page.ledger, { id, on: "2026-01-10", cents: earlier })));
  return [page, id];
}

/** Each kind of receipt, corrected and given back in every way; the files share the kinds, by time. */
export function testReceipts(kinds: Kind[]): void {
  for (const kind of kinds)
    for (const on of DAYS)
      for (const mistakes of [false, true])
        void test(`${kind.name}, received on ${on}${mistakes ? " after two mistakes" : ""}`, () =>
          assertReceipt(kind, { on, mistakes }));
}
async function assertReceipt(
  kind: Kind,
  { on, mistakes }: { on: string; mistakes: boolean },
): Promise<void> {
  await scenario(contract, async (scene) => {
    const [page, id] = await open(scene, { kind, mistakes });
    await assertDeed(page, { id, next: received(page.ledger, { id, on, ...kind.money }) });
    await page.save(asFacts(received(page.ledger, { id, on, ...kind.money })));
    const { receipts, settled } = page.charge(id);
    const last = receipts.at(-1)!;
    assert.equal(hasLaterFacts(accountOf(page.ledger, page.charge(id))), false);
    const fees = settled!.lateFee + settled!.interest;
    const parts = new Set([last.cents, fees - 1, fees, fees + 1, last.cents - 1, 5_000]);
    for (const cents of [...parts].filter((part) => part > 0)) {
      const deed = refunded(page.ledger, { id, cents });
      if (deed) await assertDeed(page, { id, ...deed });
    }
    const without = withoutLastReceipt<LedgerFacts>(page.ledger, id);
    await assertDeed(page, { id, next: without });
    for (const day of DAYS)
      for (const correction of [kind.money, ...kind.corrections])
        if (day !== on || correction !== kind.money)
          await assertDeed(page, {
            id,
            next: received(without, { id, on: day, ...correction, receiptId: last.id }),
          });
    // What came back can be received again.
    const all = refunded(page.ledger, { id, cents: last.cents })!;
    await page.save(asFacts(all.next), all.extra);
    await assertDeed(page, { id, next: received(page.ledger, { id, on: TODAY }) });
    await page.save(asFacts(received(page.ledger, { id, on: TODAY })));
    assert.equal(page.ledger.balances[id], 0);
  });
}
