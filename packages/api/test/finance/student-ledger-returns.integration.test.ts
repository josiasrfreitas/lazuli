import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  editCharge,
  expectedOn,
  hasLaterFacts,
  receivableOn,
  statementOf,
  withFate,
  withoutLastReceipt,
  type Fate,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import {
  TODAY,
  asFacts,
  assertDeed,
  contract,
  received,
  refunded,
  type Extra,
  type Money,
  type Next,
} from "../support/ledger-returns.js";
import { ledgerPage, newCharge, sibling, type LedgerPage } from "../support/ledger-scenario.js";
import { scenario } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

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
