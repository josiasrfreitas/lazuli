import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  statementOf,
  withoutLastReceipt,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import {
  asFacts,
  contract,
  received,
  refunded,
  TODAY,
  type Extra,
} from "../support/ledger-returns.js";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { now, reason, receive, scenario, type Scene } from "../support/restructure-scenario.js";

/**
 * Waived late fee and interest are written as a discount of the charges alone. They are no one-off
 * discount: nothing done with them asks for a title, and no list tells them as one.
 */
void after(() => db.$disconnect());

const actor = { actorName: "Financeiro", now };
type Opened = { scene: Scene; page: LedgerPage; late: string; soon: string };
const run = (work: (opened: Opened) => Promise<void>): Promise<void> =>
  scenario(contract, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { monthlyAmountCents: 30_000, fixedLateFeeCents: 500 },
    });
    const [late, soon] = scene.ids as [string, string];
    await work({ scene, page: await ledgerPage(scene), late, soon });
  });

/** Something was waived, as the discount it is written as, and nobody named it. */
async function assertWaived({ tx }: Scene, id: string): Promise<void> {
  const where = { installmentId: id, type: "DISCOUNT", chargeOnly: true } as const;
  const rows = await tx.installmentAdjustment.findMany({ where });
  assert.ok(rows.length > 0, "nothing was waived");
  assert.ok(rows.every(({ title }) => title === null));
}
/** Neither the charge nor a line of the list has a one-off discount, with or without a title. */
async function assertNoOneOff(page: LedgerPage, id: string): Promise<void> {
  const ledger = await page.reload();
  const charge = page.charge(id);
  assert.equal(charge.own.discount, undefined);
  assert.equal(charge.discountTitle, undefined);
  assert.equal(charge.settled?.forgiven ?? 0, 0);
  assert.ok(charge.receipts.every(({ forgivenTitle }) => forgivenTitle === undefined));
  const kinds = new Set<string>(
    statementOf(accountOf(ledger, charge), TODAY).rows.map(({ kind }) => kind),
  );
  assert.deepEqual([kinds.has("discount"), kinds.has("forgiven")], [false, false]);
}
/** Undone and done again, without a word about titles. */
async function assertReverts(page: LedgerPage, id: string): Promise<void> {
  const change = page.ledger.changes.at(-1)!.id;
  const saved = page.charge(id);
  await page.revert(change);
  await assertNoOneOff(page, id);
  await page.revert(change);
  assert.deepEqual(page.charge(id), saved);
}

void test("fees waived on the page are received, corrected, canceled and given back untitled", async () => {
  await run(async ({ scene, page, late: id }) => {
    const waived = { id, on: TODAY, cents: 30_000, withoutFees: true } as const;
    const step = async (next: LedgerFacts, extra?: Extra): Promise<void> => {
      await page.save(asFacts(next), extra);
      await assertNoOneOff(page, id);
      await assertReverts(page, id);
    };
    await step(received(page.ledger, waived));
    await assertWaived(scene, id);
    assert.equal(page.ledger.balances[id], 0);
    const receiptId = page.charge(id).receipts[0]!.id;
    const without = withoutLastReceipt<LedgerFacts>(page.ledger, id);
    await step(received(without, { ...waived, on: "2026-01-20", receiptId }));
    await step(withoutLastReceipt<LedgerFacts>(page.ledger, id));
    assert.deepEqual(page.charge(id).receipts, []);
    await step(received(page.ledger, waived));
    const back = refunded(page.ledger, { id, cents: 30_000 })!;
    await step(back.next, back.extra);
    await step(received(page.ledger, { id, on: TODAY }));
  });
});

void test("fees waived by another screen leave the page free to correct and cancel", async () => {
  await run(async ({ scene, page, late: id }) => {
    const charges = { lateFeeCents: 700, forgiveCharges: true };
    await receive(scene, { id, date: "2026-01-20", cents: 10_000, charges });
    await receive(scene, {
      id,
      date: "2026-01-25",
      cents: 5_000,
      charges: { interestCents: 0 },
    });
    await assertWaived(scene, id);
    await assertNoOneOff(page, id);
    const { id: receiptId } = page.charge(id).receipts.at(-1)!;
    const without = withoutLastReceipt<LedgerFacts>(page.ledger, id);
    await page.save(asFacts(received(without, { id, on: TODAY, cents: 6_000, receiptId })));
    await assertNoOneOff(page, id);
    await page.save(asFacts(withoutLastReceipt<LedgerFacts>(page.ledger, id)));
    await assertNoOneOff(page, id);
    await assertReverts(page, id);
  });
});

void test("a negotiation that waives fees is received over and undone untitled", async () => {
  await run(async ({ scene, page, late: id }) => {
    const request = {
      rows: [{ installmentId: id, reductionCents: 400, forgiveCharges: false }],
      newDueDate: "2026-04-20",
    };
    const { version } = await scene.service.previewTreatment(request, now);
    await scene.service.confirmTreatment(
      { ...request, version, commandId: randomUUID(), reason },
      actor,
    );
    await assertWaived(scene, id);
    await assertNoOneOff(page, id);
    await page.save(asFacts(received(page.ledger, { id, on: TODAY, cents: 10_000 })));
    await assertNoOneOff(page, id);
    await assertReverts(page, id);
    await page.save(asFacts(withoutLastReceipt<LedgerFacts>(page.ledger, id)));
    const options = await scene.service.treatmentUndoOptions(id);
    assert.equal(options?.blocker, null);
    await scene.service.undoTreatment({ agreementId: options.id, reason }, actor);
    await assertNoOneOff(page, id);
  });
});

void test("a price lowered by a collective agreement is received and undone without a title", async () => {
  await run(async ({ scene, page, soon: id }) => {
    const request = {
      contractId: scene.contractId,
      installmentIds: [id],
      newAmountCents: 25_000,
    };
    const { version } = await scene.service.previewRenegotiation(request, now);
    await scene.service.confirmRenegotiation(
      { ...request, version, commandId: randomUUID(), reason, acknowledged: true },
      actor,
    );
    await page.reload();
    const lowered = page.charge(id);
    // It lowers the price itself, and the page has always told it as a discount of the charge.
    assert.equal(lowered.own.discount, 5_000);
    assert.equal(lowered.discountTitle, undefined);
    await page.save(asFacts(received(page.ledger, { id, on: TODAY })));
    assert.equal(page.ledger.balances[id], 0);
    await page.save(asFacts(withoutLastReceipt<LedgerFacts>(page.ledger, id)));
    assert.deepEqual(page.charge(id), lowered);
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.equal(page.ledger.balances[id], 0);
  });
});
