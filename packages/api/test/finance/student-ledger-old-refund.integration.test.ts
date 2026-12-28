import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  editMany,
  givenBack,
  owedToday,
  withFate,
  withoutLastReceipt,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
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
  enrollments,
  charges: charges.map((row) => ({ ...row, extended: row.extended ?? null })),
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
  for (let turn = 0; turn < 2; turn += 1) {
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
      await page.save(asFacts(givenBack<LedgerFacts>(before, { chargeId: id, on: TODAY, cents })), {
        refunds: [{ receiptId, on: TODAY, method: "PIX", cents }],
      });
      assert.equal(page.charge(id).receipts[0]!.cents, 20_000 - cents);
      const both = await standing(scene, id);
      assert.equal(both.length, 2);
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
      await page.save(asFacts(givenBack<LedgerFacts>(before, { chargeId: id, on: TODAY })), {
        refunds: [{ receiptId: last.id, on: TODAY, method: "PIX" }],
      });
      const both = await standing(scene, id);
      assert.equal(both.length, 2);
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

void test("what the window did is a change like any other, undone and done again", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const id = scene.ids[0]!;
    await page.receive({ id, on: RECEIVED, cents: 30_000 });
    const received = page.ledger;
    const receivedIn = received.changes.at(-1)!.id;
    await refundParts(scene, { chargeId: id, cents: 10_000 });
    const returned = await page.reload();
    const { text, undone } = page.ledger.changes.at(-1)!;
    assert.match(text, /^Dinheiro devolvido: R\$\s100,00, .+\. Motivo: Aulas desmarcadas$/u);
    assert.equal(undone, false);
    await assertGoesAndComes({ scene, page, id }, { before: received, refunds: [] });
    await assert.rejects(page.revert(receivedIn), /Desfaça essa primeiro/u);
    await page.revert(receivedIn, "SINCE");
    assert.deepEqual(page.charge(id).receipts, []);
    assert.deepEqual(await standing(scene, id), []);
    for (const change of returned.changes) await page.revert(change.id);
    assert.deepEqual(plain(page.ledger), plain(returned));
    assert.deepEqual(await standing(scene, id), [ROW]);
  });
});

void test("a receipt canceled by the window, whole or in part, comes back by its undo", async () => {
  for (const cents of [30_000, 12_000]) {
    await scenario(contract, async (scene) => {
      const page = await ledgerPage(scene);
      const id = scene.ids[0]!;
      await page.receive({ id, on: RECEIVED, cents: 30_000 });
      const received = page.ledger;
      const paid = await scene.tx.paymentAllocation.findFirstOrThrow({
        where: { installmentId: id },
      });
      await scene.service.reversePayment(
        {
          commandId: randomUUID(),
          paymentEntryId: paid.paymentEntryId,
          kind: "CANCELLATION",
          seenAvailableCents: 30_000,
          allocations: [{ paymentAllocationId: paid.id, amountCents: cents }],
        },
        now,
      );
      const canceled = await page.reload();
      const change = canceled.changes.at(-1)!;
      assert.match(change.text, /^Recebimento cancelado/u);
      assert.deepEqual(plain(await page.revert(change.id)), plain(received));
      assert.deepEqual(plain(await page.revert(change.id)), plain(canceled));
    });
  }
});

/** Takes one refund off as the page does: the server's preview, and then exactly that is saved. */
async function undoOne(
  page: LedgerPage,
  { id, cents }: { id: string; cents: number },
): Promise<void> {
  const receipt = page
    .charge(id)
    .receipts.find((row) =>
      page.ledger.details.payments[row.id]!.returned.some((back) => back.cents === cents),
    )!;
  const back = page.ledger.details.payments[receipt.id]!.returned.find(
    (row) => row.cents === cents,
  )!;
  const extra = { undoneRefunds: [back.id] };
  const receipts = page
    .charge(id)
    .receipts.map((row) => (row.id === receipt.id ? { ...row, cents: row.cents + cents } : row));
  const after = await page.preview({ id, change: { receipts }, extra });
  await page.save(asFacts(after), extra);
}
/** What a charge says and owes, without what only tells one row from another. */
const money = (page: LedgerPage, id: string): object => {
  const { receipts, settled, due, canceled } = page.charge(id);
  return {
    receipts: receipts.map(({ on, cents }) => [on, cents]),
    settled,
    due,
    canceled,
    owed: owedToday(accountOf(page.ledger, page.charge(id)), TODAY),
  };
};

void test("only the refund in the middle of three goes, and the other two stay as they were", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const id = scene.ids[0]!;
    await page.receive({ id, on: RECEIVED, cents: 30_000 });
    for (const cents of [2500, 3000, 1000]) {
      await refundParts(scene, { chargeId: id, cents });
      await page.reload();
    }
    const before = page.ledger;
    const [first, middle, last] = await standing(scene, id);
    assert.equal(page.charge(id).receipts[0]!.cents, 23_500);
    await undoOne(page, { id, cents: 3000 });
    assert.equal(page.charge(id).receipts[0]!.cents, 26_500);
    assert.deepEqual(await standing(scene, id), [first, last]);
    await assertGoesAndComes(
      { scene, page, id },
      { before, refunds: [first, middle, last] as object[] },
    );
  });
});

void test("of two refunds of the same amount, the one pointed at goes", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const id = scene.ids[0]!;
    await page.receive({ id, on: RECEIVED, cents: 30_000 });
    for (let turn = 0; turn < 2; turn += 1) await refundParts(scene, { chargeId: id, cents: 2500 });
    await page.reload();
    const [older, newer] = page.ledger.details.payments[page.charge(id).receipts[0]!.id]!.returned;
    await undoOne(page, { id, cents: 2500 });
    const { returned } = page.ledger.details.payments[page.charge(id).receipts[0]!.id]!;
    assert.deepEqual(
      returned.map((row) => row.id),
      [newer!.id],
    );
    assert.notEqual(older!.id, newer!.id);
  });
});

void test("without the refund, late fee and interest are as if it had never been", async () => {
  const late = {
    lines: [
      ["2025-12-31", 30_000],
      ["2026-02-28", 30_000],
    ] as [string, number][],
    interestPct: 2,
  };
  const results: object[] = [];
  for (const isReturned of [false, true]) {
    await scenario(late, async (scene) => {
      const page = await ledgerPage(scene);
      const id = scene.ids[0]!;
      await page.receive({ id, on: "2026-01-10", cents: 10_000 });
      if (isReturned) {
        const { id: receiptId } = page.charge(id).receipts[0]!;
        await page.save(
          asFacts(
            givenBack<LedgerFacts>(page.ledger, { chargeId: id, on: "2026-01-15", cents: 5000 }),
          ),
          { refunds: [{ receiptId, on: "2026-01-15", method: "PIX", cents: 5000 }] },
        );
      }
      await page.receive({ id, on: "2026-01-25", cents: 10_000 });
      if (isReturned) {
        const before = page.ledger;
        const refunds = await standing(scene, id);
        results.push(money(page, id));
        await undoOne(page, { id, cents: 5000 });
        await assertGoesAndComes({ scene, page, id }, { before, refunds });
      }
      results.push(money(page, id));
    });
  }
  const [never, returned, undone] = results;
  assert.deepEqual(undone, never);
  assert.notDeepEqual(returned, never);
  // By hand: 2% of 300,00 for 10 days is 2,00, and of the 202,00 left for 15 days, 2,02.
  assert.equal((never as { settled: { interest: number } }).settled.interest, 402);
});

void test("a refund that canceled the charge says what has to go first, and that way works", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const id = scene.ids[0]!;
    await page.receive({ id, on: RECEIVED, cents: 30_000 });
    const received = page.ledger;
    const { id: receiptId } = page.charge(id).receipts[0]!;
    const back = givenBack<LedgerFacts>(page.ledger, { chargeId: id, on: TODAY });
    await page.save(asFacts(withFate(back, { id, fate: { do: "cancel" }, today: TODAY })), {
      refunds: [{ receiptId, on: TODAY, method: "PIX", cents: 30_000 }],
    });
    await assert.rejects(undoOne(page, { id, cents: 30_000 }), /use Reativar/u);
    await page.save(
      asFacts(
        editMany<LedgerFacts>(page.ledger, { ids: [id], deed: { do: "reactivate" }, today: TODAY })
          .ledger,
      ),
    );
    await undoOne(page, { id, cents: 30_000 });
    assert.deepEqual(
      page.charge(id).receipts,
      received.charges.find((row) => row.id === id)!.receipts,
    );
  });
});

void test("a new date given after the refund stays when the refund goes", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const id = scene.ids[0]!;
    await page.receive({ id, on: RECEIVED, cents: 30_000 });
    const { id: receiptId } = page.charge(id).receipts[0]!;
    const back = givenBack<LedgerFacts>(page.ledger, { chargeId: id, on: TODAY });
    const fate = { do: "due", due: "2026-02-20", forgives: false } as const;
    await page.save(asFacts(withFate(back, { id, fate, today: TODAY })), {
      refunds: [{ receiptId, on: TODAY, method: "PIX", cents: 30_000 }],
    });
    const before = page.ledger;
    const refunds = await standing(scene, id);
    await undoOne(page, { id, cents: 30_000 });
    assert.equal(page.charge(id).due, "2026-02-20");
    assert.equal(owedToday(accountOf(page.ledger, page.charge(id)), TODAY), 0);
    await assertGoesAndComes({ scene, page, id }, { before, refunds });
  });
});

void test("money above the charge that went back and was a credit of the next one", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id, next] = scene.ids as [string, string];
    await page.receive({ id, on: RECEIVED, cents: 35_000, answer: "next" });
    assert.equal(page.charge(next).credits.length, 1);
    const { id: receiptId } = page.charge(id).receipts[0]!;
    await page.save(
      asFacts(givenBack<LedgerFacts>(page.ledger, { chargeId: id, on: TODAY, cents: 8000 })),
      {
        refunds: [{ receiptId, on: TODAY, method: "PIX", cents: 8000 }],
      },
    );
    assert.equal(page.charge(next).credits.length, 0);
    const open = page.ledger;
    await undoOne(page, { id, cents: 8000 });
    assert.equal(page.charge(next).credits.length, 1);
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.deepEqual(plain(page.ledger), plain(open));
    await page.receive({ id: next, on: TODAY, cents: 30_000 });
    await scene.tx.$executeRaw`SAVEPOINT refused`;
    await assert.rejects(
      undoOne(page, { id, cents: 8000 }),
      /Cancele primeiro o recebimento mais recente dela/u,
    );
    await scene.tx.$executeRaw`ROLLBACK TO SAVEPOINT refused`;
    await page.save(asFacts(withoutLastReceipt<LedgerFacts>(page.ledger, next)));
    await undoOne(page, { id, cents: 8000 });
    assert.equal(page.charge(next).credits.length, 1);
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

void test("a receipt under a later negotiation of the older window, and both ways back", async () => {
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
      const [late] = scene.ids as [string];
      await page.receive({ id: late, on: TODAY, cents: 10_000 });
      const receivedIn = page.ledger.changes.at(-1)!.id;
      const paid = page.ledger;
      const rows = [{ installmentId: late, reductionCents: 0, forgiveCharges: false }];
      const values = { studentId: page.studentId, rows, newDueDate: "2026-02-15" };
      const { version } = await service.previewTreatment(values, now);
      const commandId = randomUUID();
      await service.confirmTreatment(
        { ...values, version, commandId, reason: "Combinado por telefone" },
        { actorName: "Financeiro", now },
      );
      await page.reload();
      const [agreement] = page.ledger.details.agreements;
      assert.equal(agreement!.negotiation, commandId);
      assert.equal(agreement!.reason, "Combinado por telefone");
      const agreed = page.ledger;
      await scene.tx.$executeRaw`SAVEPOINT under`;
      await assert.rejects(
        page.revert(receivedIn),
        /foi negociada em 30\/01\/2026.*desfaça primeiro a negociação/u,
      );
      await scene.tx.$executeRaw`ROLLBACK TO SAVEPOINT under`;
      assert.deepEqual(plain(await page.reload()), plain(agreed));
      await service.undoTreatment(
        { agreementId: agreement!.id, reason: "Combinado errado" },
        { actorName: "Financeiro", now },
      );
      await page.reload();
      assert.equal(page.ledger.details.agreements[0]!.undone, true);
      assert.deepEqual(plain(page.ledger), plain(paid));
      await page.revert(receivedIn);
      assert.deepEqual(page.charge(late).receipts, []);
    },
  );
});
