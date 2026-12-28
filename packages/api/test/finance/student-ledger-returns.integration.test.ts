import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { quoteSettlement, settlementKnownOn } from "@lazuli/domain";
import {
  accountOf,
  editCharge,
  expectedOn,
  givenBack,
  hasLaterFacts,
  readReceipt,
  receivableOn,
  statementOf,
  withFate,
  withReceipt,
  withoutLastReceipt,
  type LedgerFacts,
  type Fate,
  type ReceiptAnswer,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { ledgerPage, newCharge, sibling, type LedgerPage } from "../support/ledger-scenario.js";
import { scenario, type Scene } from "../support/restructure-scenario.js";

/**
 * What happens to a receipt after it is saved, worked out by the functions the finance page calls
 * and not by the server's own preview, so the two can never drift apart without a failure here.
 */
const TODAY = "2026-01-30";
const DAYS = ["2026-01-20", TODAY];
const QUOTED = [TODAY, "2026-02-10", "2026-04-15"];
void after(() => db.$disconnect());

type Next = LedgerFacts;
type Money = {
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
/** The panel for receiving, over the ledger or over what a correction starts from. */
function received(from: Next, input: Money & { id: string; receiptId?: string }): Next {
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
    reading,
    expected,
    answer,
    agreeFrom: null,
    apart: { id: randomUUID(), description: "Multa e juros" },
  });
  assert.notEqual(next, from, "the page refused the receipt");
  return next;
}

type Extra = Parameters<LedgerPage["save"]>[1];
type Deed = { next: Next; extra?: Extra } | null;
const asFacts = ({ enrollments, charges }: Next): Parameters<LedgerPage["save"]>[0] => ({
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
async function assertDeed(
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
function refunded(ledger: StudentLedger, { id, cents }: { id: string; cents: number }): Deed {
  const last = ledger.charges.find((row) => row.id === id)!.receipts.at(-1)!;
  if (cents > last.cents) return null;
  const next = givenBack<LedgerFacts>(ledger, { chargeId: id, on: TODAY, cents });
  // A part that does not cover the credit already given has no button.
  if (next === ledger) return null;
  const refunds = [{ receiptId: last.id, on: TODAY, method: "PIX", cents }];
  return { next, extra: { refunds } };
}

type Kind = {
  name: string;
  charge: "late" | "soon";
  money: Omit<Money, "on">;
  /** Partly paid ten days before. */
  earlier?: number;
  corrections: Omit<Money, "on">[];
};
const KINDS: Kind[] = [
  { name: "interest of the contract", charge: "late", money: {}, corrections: [{ cents: 12_000 }] },
  {
    name: "late fee and interest typed",
    charge: "late",
    money: { fee: 700, interest: 123 },
    corrections: [
      { fee: 200, interest: 723 },
      { fee: 900, interest: 0 },
    ],
  },
  {
    name: "a discount for paying on time",
    charge: "soon",
    money: {},
    corrections: [{ cents: 26_500, answer: "open" }],
  },
  {
    name: "late fee and interest forgiven",
    charge: "late",
    money: { cents: 30_000, withoutFees: true },
    corrections: [{}],
  },
  {
    name: "less than what was due",
    charge: "late",
    money: { cents: 10_000, answer: "open" },
    corrections: [{ cents: 10_000, answer: "forgive" }],
  },
  {
    name: "credit for the next one",
    charge: "soon",
    money: { cents: 41_000, answer: "next" },
    corrections: [{ cents: 41_000, answer: "keep" }, { cents: 33_000, answer: "next" }, {}],
  },
  {
    name: "money kept above the charge",
    charge: "soon",
    money: { cents: 41_000, answer: "keep" },
    corrections: [{ cents: 41_000, answer: "next" }],
  },
  {
    name: "two receipts",
    charge: "late",
    money: {},
    earlier: 9_000,
    corrections: [{ cents: 5_000, answer: "open" }],
  },
];

const contract = {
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

for (const kind of KINDS)
  for (const on of DAYS)
    for (const mistakes of [false, true])
      void test(`${kind.name}, received on ${on}${mistakes ? " after two mistakes" : ""}`, async () => {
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
      });

/** The number that the receiving panel says is left, and that the list says once it is saved. */
function leftToday(ledger: Next, id: string): number {
  const account = accountOf(
    ledger,
    ledger.charges.find((row) => row.id === id)!,
  );
  return expectedOn(account, TODAY).total;
}
type Gone = {
  name: string;
  paid?: number;
  /** Nothing means that the receipt was a mistake. */
  back: "all" | "part" | "mistake";
  /** Another receipt stays on the books. */
  stays?: number;
};
const GONE: Gone[] = [
  { name: "all of a full payment given back", back: "all" },
  { name: "part of a full payment given back", back: "part" },
  { name: "all of a partial payment given back", paid: 10_000, back: "all" },
  { name: "part of a partial payment given back", paid: 10_000, back: "part" },
  { name: "the second payment given back", paid: 10_000, back: "all", stays: 8_000 },
  { name: "a full payment cancelled", back: "mistake" },
  { name: "a partial payment cancelled", paid: 10_000, back: "mistake" },
  { name: "the second payment cancelled", paid: 10_000, back: "mistake", stays: 8_000 },
];
const EARLY = "2026-01-20";
const PART = 5_000;

/** Received on an earlier day, and gone today. */
async function gone(
  page: LedgerPage,
  { id, paid, back, stays }: Gone & { id: string },
): Promise<void> {
  if (stays) await page.save(asFacts(received(page.ledger, { id, on: EARLY, cents: stays })));
  const money = paid ? { cents: paid, answer: "open" as const } : {};
  await page.save(asFacts(received(page.ledger, { id, on: EARLY, ...money })));
  if (back === "mistake") {
    await page.save(asFacts(withoutLastReceipt<LedgerFacts>(page.ledger, id)));
    return;
  }
  const last = page.charge(id).receipts.at(-1)!;
  const deed = refunded(page.ledger, { id, cents: back === "all" ? last.cents : PART })!;
  await page.save(asFacts(deed.next), deed.extra);
}

for (const kind of GONE)
  for (const [index, due] of ["late", "not due yet"].entries())
    void test(`${kind.name}, ${due}: what the panel says is left is what stays open`, async () => {
      await scenario(contract, async (scene) => {
        await scene.tx.contract.update({
          where: { id: scene.contractId },
          data: { monthlyAmountCents: 30_000 },
        });
        const page = await ledgerPage(scene);
        const id = scene.ids[index]!;
        await gone(page, { ...kind, id });
        for (const on of [EARLY, "2026-01-25", TODAY]) {
          const account = accountOf(page.ledger, page.charge(id));
          const { total } = receivableOn(account, on).expected;
          for (const cents of [undefined, 3_000, total - 1_000]) {
            const money = cents ? { cents, answer: "open" as const } : {};
            const next = received(page.ledger, { id, on, ...money });
            const said = leftToday(next, id);
            // The amount suggested pays it all, whatever happened after that day.
            if (cents === undefined) assert.equal(said, 0, `${on}: ${total} leaves ${said}`);
            else assert.ok(said > 0, `${on}: ${cents} leaves nothing`);
            await page.save(asFacts(next));
            assert.equal(leftToday(page.ledger, id), said);
            if (cents === undefined) assert.equal(page.ledger.balances[id], 0);
            await page.revert(page.ledger.changes.at(-1)!.id);
          }
        }
      });
    });

const sumOfRows = (ledger: Next, id: string): number[] => {
  const account = accountOf(
    ledger,
    ledger.charges.find((row) => row.id === id)!,
  );
  const { rows, left } = statementOf(account, TODAY);
  return [rows.reduce((sum, { cents }) => sum + cents, 0), left];
};
const FATES: Fate[] = [
  { do: "open" },
  { do: "cancel" },
  { do: "due", due: "2026-03-05", forgives: false },
  { do: "due", due: "2026-03-05", forgives: true },
  { do: "due", due: "2025-12-15", forgives: false },
];
type Back = {
  name: string;
  money: Omit<Money, "on">;
  stays?: number;
  /** More time given after the receipt, so the server works out the refund first. */
  held?: true;
};
const RETURNED: Back[] = [
  { name: "all of it", money: {} },
  { name: "late fee and interest typed", money: { fee: 700, interest: 123 } },
  { name: "a part", money: { cents: 10_000, answer: "open" } },
  { name: "the second of two", money: {}, stays: 8_000 },
  {
    name: "a part, with more time given later",
    money: { cents: 10_000, answer: "open" },
    held: true,
  },
  {
    name: "a part, with another that stays",
    money: { cents: 9_000, answer: "open" },
    stays: 8_000,
  },
];
type Refunds = NonNullable<NonNullable<Extra>["refunds"]>;
/** The money given back, by the page alone or by the server when something came later. */
async function returnedBy(
  page: LedgerPage,
  { id, reason }: { id: string; reason: string },
): Promise<{ basis: Next; refunds: Refunds }> {
  const { receipts } = page.charge(id);
  const last = receipts.at(-1)!;
  const deed = refunded(page.ledger, { id, cents: last.cents })!;
  const refunds = deed.extra!.refunds!.map((row) => ({ ...row, reason }));
  if (!hasLaterFacts(accountOf(page.ledger, page.charge(id)))) return { basis: deed.next, refunds };
  const change = { receipts: [...receipts.slice(0, -1), { ...last, cents: 0 }] };
  return { basis: await page.preview({ id, change, extra: { refunds } }), refunds };
}
/** All of the last receipt given back, with what the charge becomes, in one save. */
async function assertFate(
  page: LedgerPage,
  { id, fate, stays }: { id: string; fate: Fate; stays: number | undefined },
): Promise<void> {
  const last = page.charge(id).receipts.at(-1)!;
  const reason = "A família pediu o dinheiro de volta";
  const { basis, refunds } = await returnedBy(page, { id, reason });
  const next = withFate(basis, { id, fate, today: TODAY });
  await assertDeed(page, { id, next, extra: { refunds } });
  await page.save(asFacts(next), { refunds });
  const [sum, left] = sumOfRows(page.ledger, id);
  assert.equal(sum, left, `${JSON.stringify(fate)}: the statement does not add up`);
  const { canceled, receipts, due: day } = page.charge(id);
  assert.equal(canceled, fate.do === "cancel" && !stays);
  if (fate.do === "cancel") assert.equal(left, 0);
  if (fate.do === "due") assert.equal(day, fate.due);
  if (stays) assert.equal(receipts[0]!.cents, stays);
  const [back] = page.ledger.details.payments[last.id]!.returned;
  assert.deepEqual([back?.cents, back?.on, back?.reason], [last.cents, TODAY, reason]);
  await page.revert(page.ledger.changes.at(-1)!.id);
  assert.deepEqual(page.ledger.details.payments[last.id]!.returned, []);
}
for (const { name, money, stays, held } of RETURNED)
  for (const [index, due] of ["late", "not due yet"].entries())
    void test(`given back, ${name}, ${due}: open, canceled or for another day in one save`, async () => {
      await scenario(contract, async (scene) => {
        await scene.tx.contract.update({
          where: { id: scene.contractId },
          data: { monthlyAmountCents: 30_000 },
        });
        const page = await ledgerPage(scene);
        const id = scene.ids[index]!;
        if (index === 1 && "fee" in money) return;
        if (stays)
          await page.save(
            asFacts(received(page.ledger, { id, on: EARLY, cents: stays, answer: "open" })),
          );
        await page.save(asFacts(received(page.ledger, { id, on: "2026-01-25", ...money })));
        if (held)
          await page.save(
            asFacts(
              editCharge<LedgerFacts>(page.ledger, {
                id,
                fields: { due: "2026-02-20" },
                today: TODAY,
              }).ledger,
            ),
          );
        // A date that had not come yet just changes; nothing was agreed over the receipt.
        assert.equal(
          hasLaterFacts(accountOf(page.ledger, page.charge(id))),
          Boolean(held) && index === 0,
        );
        for (const fate of FATES) {
          if (held && fate.do === "due" && fate.due < TODAY) continue;
          await assertFate(page, { id, fate, stays });
        }
      });
    });

void test("money split with a sibling goes back only from this student", async () => {
  await scenario(contract, async (scene) => {
    const { studentId, chargeId } = await sibling(scene);
    const page = await ledgerPage(scene);
    const other = await ledgerPage(scene, studentId);
    const [id] = scene.ids as [string];
    const [row] = await scene.service.payerOpenCharges({
      studentId: page.studentId,
      payerId: scene.payerId,
      now: new Date(`${TODAY}T15:00:00Z`),
    });
    const settled = { punctual: 0, lateFee: 0, interest: 0, forgiven: 0, excess: 0, pending: 0 };
    const receipt = { id: randomUUID(), on: TODAY, cents: 8_000, method: "PIX" };
    const next = received(page.ledger, { id, on: TODAY });
    const own = next.charges.find((charge) => charge.id === id)!.receipts.at(-1)!;
    await page.save(asFacts(next), {
      others: [{ chargeId, version: row!.version, receipt, settled }],
      payments: [{ id: randomUUID(), receiptIds: [own.id, receipt.id] }],
    });
    const deed = refunded(page.ledger, { id, cents: own.cents })!;
    await assertDeed(page, { id, ...deed });
    await assertDeed(page, { id, next: withoutLastReceipt<LedgerFacts>(page.ledger, id) });
    await other.reload();
    assert.equal(other.ledger.balances[chargeId], 0);
  });
});

void test("a book given back is canceled with the student keeping it, and comes back whole", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const book = newCharge({ kind: "MATERIAL", description: "Essentials 1", due: TODAY });
    await page.save({ ...page.ledger, charges: [...page.ledger.charges, book] });
    await page.save(asFacts(received(page.ledger, { id: book.id, on: TODAY })));
    const { basis, refunds } = await returnedBy(page, { id: book.id, reason: "Veio com defeito" });
    for (const bookKept of [true, false]) {
      const fate = { do: "cancel", bookKept } as const;
      const next = withFate(basis, { id: book.id, fate, today: TODAY });
      await assertDeed(page, { id: book.id, next, extra: { refunds } });
      await page.save(asFacts(next), { refunds });
      assert.equal(page.charge(book.id).canceled, true);
      assert.equal(Boolean(page.charge(book.id).bookKept), bookKept);
      await page.revert(page.ledger.changes.at(-1)!.id);
    }
  });
});
