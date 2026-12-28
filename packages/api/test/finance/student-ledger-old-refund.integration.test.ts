import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  givenBack,
  owedToday,
  withoutLastReceipt,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

/**
 * Money given back by the window that refunds a part of a receipt, with its day, method, reference
 * and proof, and what the finance page reads, undoes and does again around it.
 */
void after(() => db.$disconnect());

const TODAY = "2026-01-30";
const RECEIVED = "2026-01-20";
const GIVEN = "2026-01-25";
const contract = {
  lines: [
    ["2026-01-31", 30_000],
    ["2026-02-28", 30_000],
    ["2026-03-31", 30_000],
  ] as [string, number][],
};

const asFacts = ({
  enrollments,
  charges,
}: LedgerFacts): Pick<StudentLedger, "enrollments" | "charges"> => ({
  enrollments: enrollments as StudentLedger["enrollments"],
  charges: charges.map((row) => ({ ...row, extended: row.extended ?? null })) as LedgerCharge[],
});
const plain = ({ charges, enrollments, balances }: StudentLedger): object => ({
  charges,
  enrollments,
  balances,
});

/** Every refund that stands for a charge, as whoever recorded it left it. */
async function standing({ tx }: Scene, installmentId: string): Promise<object[]> {
  return tx.paymentReversal.findMany({
    where: {
      deletedAt: null,
      kind: "REFUND",
      allocations: { some: { deletedAt: null, allocation: { installmentId } } },
    },
    orderBy: { createdAt: "asc" },
    select: {
      amountCents: true,
      occurredOn: true,
      refundMethod: true,
      refundReference: true,
      reason: true,
      proofs: { where: { deletedAt: null }, select: { fileName: true } },
    },
  });
}
const ROW = {
  amountCents: 10_000,
  occurredOn: new Date(GIVEN),
  refundMethod: "CASH",
  refundReference: "Recibo 12",
  reason: "Aulas desmarcadas",
  proofs: [{ fileName: "devolucao.pdf" }],
};

/** What the window sends, and the file it attaches afterwards. */
async function refundParts(
  { tx, service }: Scene,
  { chargeId, cents, of }: { chargeId: string; cents: number; of?: number },
): Promise<void> {
  const paid = await tx.paymentAllocation.findFirstOrThrow({
    where: {
      installmentId: chargeId,
      deletedAt: null,
      paymentEntry: { deletedAt: null },
      ...(of && { amountCents: of }),
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, paymentEntryId: true },
  });
  const options = await service.paymentReversalOptions(paid.paymentEntryId);
  const { id } = await service.reversePayment(
    {
      commandId: randomUUID(),
      paymentEntryId: paid.paymentEntryId,
      kind: "REFUND",
      occurredOn: new Date(GIVEN),
      refundMethod: "CASH",
      refundReference: "Recibo 12",
      reason: "Aulas desmarcadas",
      seenAvailableCents: options.availableAmountCents,
      allocations: [{ paymentAllocationId: paid.id, amountCents: cents }],
    },
    now,
  );
  const { createdById } = await tx.paymentReversal.findUniqueOrThrow({ where: { id } });
  await tx.paymentReversalProof.create({
    data: {
      paymentReversalId: id,
      fileName: "devolucao.pdf",
      contentType: "application/pdf",
      byteLength: 100,
      sha256: "0".repeat(64),
      bucket: "test",
      key: randomUUID(),
      uploadedById: createdById,
    },
  });
}

/** Received in full on the page, and a third of it given back by the window. */
async function returnedInPart(
  work: (input: {
    scene: Scene;
    page: LedgerPage;
    id: string;
    receivedIn: string;
  }) => Promise<void>,
): Promise<void> {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const id = scene.ids[0]!;
    await page.receive({ id, on: RECEIVED, cents: 30_000 });
    const receivedIn = page.ledger.changes.at(-1)!.id;
    await refundParts(scene, { chargeId: id, cents: 10_000 });
    await page.reload();
    await work({ scene, page, id, receivedIn });
  });
}

/** Undone and done again twice, the refund of the window is the same row all along. */
async function assertGoesAndComes(
  { scene, page, id }: { scene: Scene; page: LedgerPage; id: string },
  { before, refunds }: { before: StudentLedger; refunds: object[] },
): Promise<void> {
  const saved = page.ledger;
  const after = await standing(scene, id);
  const change = saved.changes.at(-1)!.id;
  for (const _ of [1, 2]) {
    assert.deepEqual(plain(await page.revert(change)), plain(before));
    assert.deepEqual(await standing(scene, id), refunds);
    assert.deepEqual(plain(await page.revert(change)), plain(saved));
    assert.deepEqual(await standing(scene, id), after);
  }
}

void test("the page reads a part given back with its day and amount", async () => {
  await returnedInPart(async ({ scene, page, id }) => {
    const [receipt, ...others] = page.charge(id).receipts;
    assert.deepEqual(others, []);
    assert.equal(receipt!.cents, 20_000);
    assert.equal(receipt!.on, RECEIVED);
    assert.deepEqual(
      accountOf(page.ledger, page.charge(id)).history.refunds.map(
        ({ date, sourceId, amountCents }) => ({ date, sourceId, amountCents }),
      ),
      [{ date: GIVEN, sourceId: receipt!.id, amountCents: 10_000 }],
    );
    assert.deepEqual(await standing(scene, id), [ROW]);
  });
});

void test("the rest goes back on the page, and undoing it keeps the part of the window", async () => {
  await returnedInPart(async (input) => {
    const { scene, page, id } = input;
    for (const cents of [10_000, 20_000]) {
      const before = page.ledger;
      const { id: receiptId } = page.charge(id).receipts[0]!;
      await page.save(asFacts(givenBack<LedgerFacts>(before, id, { on: TODAY, cents })), {
        refunds: [{ receiptId, on: TODAY, method: "PIX", cents }],
      });
      assert.equal(page.charge(id).receipts[0]!.cents, 20_000 - cents);
      assert.equal((await standing(scene, id)).length, 2);
      await assertGoesAndComes(input, { before, refunds: [ROW] });
      await page.revert(page.ledger.changes.at(-1)!.id);
    }
  });
});

void test("a part of either of two receipts goes back, and only that one gets smaller", async () => {
  for (const [of, left] of [
    [12_000, [2000, 18_000]],
    [18_000, [12_000, 8000]],
  ] as const) {
    await scenario(contract, async (scene) => {
      const page = await ledgerPage(scene);
      const id = scene.ids[0]!;
      await page.receive({ id, on: "2026-01-10", cents: 12_000 });
      await page.receive({ id, on: RECEIVED, cents: 18_000 });
      const known = page.charge(id).receipts.map((row) => row.id);
      await refundParts(scene, { chargeId: id, cents: 10_000, of });
      await page.reload();
      const { receipts } = page.charge(id);
      assert.deepEqual(
        receipts.map(({ id: receiptId, cents }) => [receiptId, cents]),
        known.map((receiptId, index) => [receiptId, left[index]]),
      );
      const before = page.ledger;
      const { refunds } = accountOf(before, page.charge(id)).history;
      assert.deepEqual(
        refunds.map(({ sourceId, amountCents }) => [sourceId, amountCents]),
        [[known[of === 12_000 ? 0 : 1], 10_000]],
      );
      assert.equal(owedToday(accountOf(before, page.charge(id)), TODAY), 10_000);
      const last = receipts[1]!;
      await page.save(asFacts(givenBack<LedgerFacts>(before, id, { on: TODAY })), {
        refunds: [{ receiptId: last.id, on: TODAY, method: "PIX" }],
      });
      assert.equal((await standing(scene, id)).length, 2);
      await assertGoesAndComes({ scene, page, id }, { before, refunds: [ROW] });
    });
  }
});

void test("the rest of the receipt canceled by the window opens the charge, and nothing is lost", async () => {
  await returnedInPart(async (input) => {
    const { scene, page, id } = input;
    const { service, tx } = scene;
    const paid = await tx.paymentAllocation.findFirstOrThrow({ where: { installmentId: id } });
    await service.reversePayment(
      {
        commandId: randomUUID(),
        paymentEntryId: paid.paymentEntryId,
        kind: "CANCELLATION",
        seenAvailableCents: 20_000,
        allocations: [{ paymentAllocationId: paid.id, amountCents: 20_000 }],
      },
      now,
    );
    await page.reload();
    const before = page.ledger;
    assert.equal(page.charge(id).receipts[0]!.cents, 0);
    assert.equal(owedToday(accountOf(before, page.charge(id)), TODAY), 30_000);
    await page.receive({ id, on: TODAY, cents: 30_000 });
    assert.equal(owedToday(accountOf(page.ledger, page.charge(id)), TODAY), 0);
    await assertGoesAndComes(input, { before, refunds: [ROW] });
  });
});

void test("a receipt that had a part returned is not undone, and nothing changes", async () => {
  await returnedInPart(async (input) => {
    const { scene, page, id, receivedIn } = input;
    const before = page.ledger;
    await assert.rejects(page.revert(receivedIn), /mudou depois, em outra tela/u);
    await scene.tx.$executeRaw`SAVEPOINT refused`;
    await assert.rejects(page.save(asFacts(withoutLastReceipt(before, id))), /Nada foi salvo/u);
    await scene.tx.$executeRaw`ROLLBACK TO SAVEPOINT refused`;
    await page.reload();
    assert.deepEqual(plain(page.ledger), plain(before));
    assert.deepEqual(await standing(scene, id), [ROW]);
  });
});

void test("a change of another charge is undone without touching the part returned", async () => {
  await returnedInPart(async (input) => {
    const { page, scene } = input;
    const before = page.ledger;
    await page.change(scene.ids[2]!, { due: "2026-04-05" });
    await assertGoesAndComes(input, { before, refunds: [ROW] });
  });
});

/** The rows of a contract and every other record that the older windows write. */
const others = async ({ tx, contractId }: Scene): Promise<object> => ({
  agreements: await tx.installmentAgreement.findMany({
    where: { installment: { order: { contractId } }, deletedAt: null },
    orderBy: { id: "asc" },
    select: { id: true, newDueDate: true, reductionCents: true },
  }),
  contract: await tx.contract.findUniqueOrThrow({
    where: { id: contractId },
    select: { endsOn: true },
  }),
});

void test("a new end and an extra installment of the contract window stand under the page's undo", async () => {
  await scenario({ ...contract, term: ["2026-01-01", "2026-03-31"] }, async (scene) => {
    const page = await ledgerPage(scene);
    const id = scene.ids[0]!;
    await page.receive({ id, on: RECEIVED, cents: 30_000 });
    const receivedIn = page.ledger.changes.at(-1)!.id;
    await scene.confirm(
      [{ type: "ADD", orderId: scene.orderId, dueDate: "2026-04-30", amountCents: 12_000 }],
      "2026-04-30",
    );
    await page.reload();
    const [enrollment] = page.ledger.enrollments;
    assert.equal(enrollment!.end, "2026-04-30");
    const extra = page.ledger.charges.find(({ due }) => due === "2026-04-30")!;
    assert.equal(extra.cents, 12_000);
    const before = page.ledger;
    const kept = await others(scene);
    await page.revert(receivedIn);
    assert.deepEqual(page.charge(id).receipts, []);
    assert.deepEqual(page.charge(extra.id), extra);
    assert.deepEqual(await others(scene), kept);
    await page.revert(receivedIn);
    assert.deepEqual(plain(page.ledger), plain(before));
    await page.change(extra.id, { cents: 15_000 });
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.deepEqual(plain(page.ledger), plain(before));
    assert.deepEqual(await others(scene), kept);
  });
});

void test("a negotiation of the older window stands while the page undoes something else", async () => {
  await scenario(
    {
      lines: [
        ["2025-12-31", 30_000],
        ["2026-02-28", 30_000],
      ],
      interestPct: 2,
    },
    async (scene) => {
      const { service } = scene;
      const page = await ledgerPage(scene);
      const [late, next] = scene.ids as [string, string];
      const rows = [{ installmentId: late, reductionCents: 0, forgiveCharges: false }];
      const values = { studentId: page.studentId, rows, newDueDate: "2026-02-15" };
      const { version } = await service.previewTreatment(values, now);
      await service.confirmTreatment(
        { ...values, version, commandId: randomUUID(), reason: "Combinado por telefone" },
        { actorName: "Financeiro", now },
      );
      await page.reload();
      const before = page.ledger;
      const kept = await others(scene);
      assert.equal(page.charge(late).due, "2026-02-15");
      await page.receive({ id: next, on: TODAY, cents: 30_000 });
      const change = page.ledger.changes.at(-1)!.id;
      const saved = page.ledger;
      await page.revert(change);
      assert.deepEqual(plain(page.ledger), plain(before));
      assert.deepEqual(await others(scene), kept);
      await page.revert(change);
      assert.deepEqual(plain(page.ledger), plain(saved));
      assert.deepEqual(await others(scene), kept);
    },
  );
});
