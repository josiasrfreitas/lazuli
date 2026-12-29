import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  fitReceipt,
  quoteSettlement,
  recordReceipt,
  settledFrom,
  settlementKnownOn,
} from "@lazuli/domain";
import {
  accountOf,
  editCharge,
  expectedOn,
  giveMoreTime,
  withSpreadReceipt,
} from "@lazuli/domain/student-ledger";
import {
  saveStudentLedgerInputSchema,
  type LedgerCharge,
  type StudentLedger,
} from "@lazuli/validators";
import { readStudentLedgers } from "../../src/finance/index.js";
import { ledgerPage, newCharge, sibling, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

const contract = {
  lines: [
    ["2025-12-31", 30_000],
    ["2026-01-31", 30_000],
    ["2026-02-28", 30_000],
  ] as [string, number][],
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};
const TODAY = "2026-01-30";
void after(() => db.$disconnect());

const LATER = ["2026-01-30", "2026-02-01", "2026-03-31", "2026-07-15"];
/** What every charge will cost from now on: all that has to come back of a timeline. */
const pricesOf = ({ timelines }: StudentLedger): [string, number[]][] =>
  Object.entries(timelines)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([id, timeline]) => [
      id,
      LATER.map((on) => quoteSettlement(settlementKnownOn(timeline, on)).settlementCents),
    ]);
type Compared = Omit<StudentLedger, "changes" | "version" | "details" | "timelines"> & {
  prices: [string, number[]][];
};
const without = (ledger: StudentLedger): Compared => {
  const { changes: _changes, version: _version, details: _details, ...rest } = ledger;
  const { timelines: _timelines, ...facts } = rest;
  return { ...facts, prices: pricesOf(ledger) };
};
const lastChange = ({ changes }: StudentLedger): string => changes.at(-1)!.id;

/** Undoing gives back exactly what was there, and redoing exactly what had been saved. */
async function assertUndoes(page: LedgerPage, before: StudentLedger): Promise<void> {
  const saved = page.ledger;
  const undone = await page.revert(lastChange(saved));
  assert.deepEqual(without(undone), without(before));
  assert.equal(undone.changes.at(-1)!.undone, true);
  const redone = await page.revert(lastChange(saved));
  assert.deepEqual(without(redone), without(saved));
}

void test("a late receipt is saved once, as it was previewed, and can be undone and redone", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const before = page.ledger;
    const [id] = scene.ids as [string];
    const { total, interest } = expectedOn(accountOf(page.ledger, page.charge(id)), TODAY);
    const commandId = randomUUID();
    const { wanted } = page.paid({ id, on: TODAY, cents: total });
    await page.save(wanted, { commandId });
    assert.equal(interest, 600);
    assert.equal(page.charge(id).settled?.interest, interest);
    assert.equal(page.ledger.balances[id], 0);
    assert.equal(lastChange(page.ledger), commandId);
    const values = saveStudentLedgerInputSchema.parse({
      studentId: page.studentId,
      commandId,
      text: "Alteração de teste",
      version: before.version,
      enrollments: { put: [], remove: [] },
      charges: { put: wanted.charges.filter((row) => !before.charges.includes(row)), remove: [] },
    });
    const again = await scene.service.saveStudentLedger(values, { actorName: "Outro", now });
    assert.equal(again.version, page.ledger.version);
    assert.equal(await scene.tx.paymentEntry.count({ where: { payerId: scene.payerId } }), 1);
    await assert.rejects(
      scene.service.saveStudentLedger({ ...values, text: "Outra coisa" }, { actorName: "", now }),
      /já foi usado/,
    );
    await assert.rejects(
      scene.service.saveStudentLedger(
        { ...values, commandId: randomUUID() },
        { actorName: "", now },
      ),
      /mudou em outra tela/,
    );
    await assertUndoes(page, before);
  });
});

void test("a short payment leaves the rest open and the next one settles it", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    await page.receive({ id, on: "2026-01-20", cents: 10_000, answer: "open" });
    const partial = page.ledger;
    assert.ok(partial.balances[id]! > 20_000);
    const { total } = expectedOn(accountOf(page.ledger, page.charge(id)), TODAY);
    await page.receive({ id, on: TODAY, cents: total });
    assert.equal(page.ledger.balances[id], 0);
    assert.equal(page.charge(id).receipts.length, 2);
    await assertUndoes(page, partial);
  });
});

void test("less than what was owed can be forgiven, with the late fee written down", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [late, soon] = scene.ids as [string, string];
    const before = page.ledger;
    await page.receive({ id: late, on: TODAY, cents: 28_000, answer: "forgive" });
    assert.equal(page.ledger.balances[late], 0);
    assert.ok(page.charge(late).settled!.forgiven > 0);
    await assertUndoes(page, before);
    await page.receive({ id: soon, on: TODAY, cents: 25_000, answer: "forgive" });
    assert.equal(page.ledger.balances[soon], 0);
    await page.revert(lastChange(page.ledger));
    await page.revert(lastChange({ ...page.ledger, changes: page.ledger.changes.slice(0, 1) }));
    await page.receive({ id: late, on: TODAY, cents: 32_000, answer: "fee", lateFee: 1_500 });
    assert.deepEqual(
      [page.charge(late).settled!.lateFee, page.charge(late).settled!.interest],
      [1_500, 500],
    );
  });
});

void test("late fee and interest typed by hand are saved as previewed, and can be corrected", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [late] = scene.ids as [string];
    const settledOf = (): number[] => {
      const { lateFee, interest } = page.charge(late).settled!;
      return [lateFee, interest];
    };
    const before = page.ledger;
    for (const [lateFee, interest] of [
      [0, 1000],
      [1200, 0],
      [300, 1000],
      [100, 200],
    ] as const) {
      const cents = 30_000 + lateFee + interest;
      await page.receive({ id: late, on: TODAY, cents, answer: "fee", lateFee });
      assert.deepEqual(settledOf(), [lateFee, interest]);
      assert.equal(page.ledger.balances[late], 0);
      await assertUndoes(page, before);
      await page.revert(lastChange(page.ledger));
    }
    await page.receive({ id: late, on: TODAY, cents: 31_300, answer: "fee", lateFee: 300 });
    const { receipts, settled } = page.charge(late);
    await page.change(late, {
      receipts: [{ ...receipts[0]!, cents: 31_500 }],
      settled: { ...settled!, lateFee: 800, interest: 700 },
    });
    assert.deepEqual(settledOf(), [800, 700]);
  });
});

void test("money above the charge goes to the next one, stays with the enrollment or is kept", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [late, soon, last] = scene.ids as [string, string, string];
    const start = page.ledger;
    const receiptId = await page.receive({ id: soon, on: TODAY, cents: 35_000, answer: "next" });
    assert.deepEqual(page.charge(last).credits, [{ from: soon, cents: 5_000 }]);
    assert.equal(page.ledger.balances[last], 25_000);
    assert.deepEqual(page.charge(soon).receipts, [
      { id: receiptId, on: TODAY, cents: 35_000, method: "PIX" },
    ]);
    // One payment, with a part on each charge.
    const payment = await scene.tx.paymentEntry.findFirstOrThrow({
      where: { payerId: scene.payerId },
      include: { allocations: true },
    });
    assert.deepEqual([payment.amountCents, payment.allocations.length], [35_000, 2]);
    await assertUndoes(page, start);
    // The charge that has the credit is settled with what is missing.
    const { total } = expectedOn(accountOf(page.ledger, page.charge(last)), TODAY);
    assert.equal(total, 22_000);
    await page.receive({ id: last, on: TODAY, cents: total });
    assert.equal(page.ledger.balances[last], 0);
    const beforeLast = page.ledger;
    await page.receive({ id: late, on: TODAY, cents: 40_000, answer: "next" });
    assert.deepEqual(page.ledger.enrollments[0]!.credits, [{ from: late, cents: 10_000 }]);
    await assertUndoes(page, beforeLast);
    const [held] = page.charge(late).receipts;
    const settled = page.charge(late).settled!;
    // The school gives that money back: the receipt stays with what was kept.
    await page.save(
      {
        enrollments: page.ledger.enrollments.map((row) => ({ ...row, credits: [] })),
        charges: page.ledger.charges.map((row) =>
          row.id === late
            ? {
                ...row,
                receipts: [{ ...held!, cents: 30_000 }],
                settled: { ...settled, excess: 0 },
              }
            : row,
        ),
      },
      { refunds: [{ receiptId: held!.id, on: TODAY, method: "PIX", cents: 10_000 }] },
    );
    const refund = await scene.tx.paymentReversal.findFirstOrThrow({
      where: { kind: "REFUND", paymentEntry: { payerId: scene.payerId } },
    });
    assert.equal(refund.amountCents, 10_000);
    assert.equal(page.ledger.balances[late], 0);
  });
});

void test("money kept with no destination is a paid charge of its own underneath", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [, soon] = scene.ids as [string, string];
    const before = page.ledger;
    await page.receive({ id: soon, on: TODAY, cents: 36_000, answer: "keep", method: null });
    assert.equal(page.charge(soon).settled?.excess, 6_000);
    assert.equal(page.charge(soon).receipts[0]?.method, null);
    assert.equal(page.ledger.charges.length, 3);
    const held = await scene.tx.installment.findFirstOrThrow({
      where: { excessOfId: soon },
      include: { order: true, allocations: true },
    });
    assert.deepEqual(
      [held.order.contractId, held.order.registrationId, held.allocations[0]?.amountCents],
      [null, null, 6_000],
    );
    await assertUndoes(page, before);
  });
});

void test("a receipt dated before another goes in without disturbing it, and goes back", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [late] = scene.ids as [string];
    const later = await page.receive({ id: late, on: TODAY, cents: 10_000 });
    const before = page.ledger;
    const on = "2026-01-10";
    const receipt = { id: randomUUID(), on, cents: 5_000, method: "PIX" };
    const history = page.ledger.timelines[late]!;
    const request = {
      history,
      date: on,
      amountCents: receipt.cents,
      recordedAt: now.toISOString(),
    };
    const { priced } = fitReceipt(request);
    const after = recordReceipt(request, { priced: priced!, sourceId: receipt.id });
    const receipts = [receipt, ...page.charge(late).receipts];
    await page.change(late, { receipts, settled: settledFrom(after, receipts) });
    assert.equal(page.charge(late).receipts.length, 2);
    assert.ok(page.charge(late).receipts.some(({ id, cents }) => id === later && cents === 10_000));
    assert.equal(
      await scene.tx.paymentReversal.count({ where: { paymentEntry: { payerId: scene.payerId } } }),
      0,
    );
    await assertUndoes(page, before);
  });
});

void test("money received before an agreement is undone first by the agreement, then by itself", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [late] = scene.ids as [string];
    const before = page.ledger;
    await page.receive({ id: late, on: "2026-01-20", cents: 10_000 });
    const received = page.ledger;
    const agreed = giveMoreTime(received, {
      charge: page.charge(late),
      due: "2026-03-10",
      today: TODAY,
    });
    const { due, extended = null, settled } = agreed.charges.find(({ id }) => id === late)!;
    await page.change(late, { due, extended, settled });
    await assert.rejects(page.revert(lastChange(received)), /Desfaça essa primeiro ou volte/);
    await page.revert(lastChange(received), "SINCE");
    assert.deepEqual(without(page.ledger), without(before));
  });
});

void test("correcting the day or the amount keeps the receipt, its proofs and the history", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [, soon] = scene.ids as [string, string];
    const receiptId = await page.receive({ id: soon, on: TODAY, cents: 27_000 });
    const payment = page.ledger.details.payments[receiptId]!;
    const user = await scene.tx.user.findFirstOrThrow();
    await scene.tx.paymentProof.create({
      data: {
        paymentEntryId: payment.id,
        fileName: "comprovante.pdf",
        contentType: "application/pdf",
        byteLength: 10,
        sha256: "0".repeat(64),
        bucket: "teste",
        key: randomUUID(),
        uploadedById: user.id,
      },
    });
    const before = await page.reload();
    const [receipt] = page.charge(soon).receipts;
    await page.change(soon, { receipts: [{ ...receipt!, on: "2026-01-28", method: "CASH" }] });
    assert.deepEqual(page.charge(soon).receipts, [
      { id: receiptId, on: "2026-01-28", cents: 27_000, method: "CASH" },
    ]);
    assert.equal(page.ledger.details.payments[receiptId]?.proofs.length, 1);
    assert.equal(
      await scene.tx.paymentReversal.count({
        where: { kind: "CANCELLATION", paymentEntry: { payerId: scene.payerId } },
      }),
      1,
    );
    await page.revert(lastChange(page.ledger));
    assert.deepEqual(without({ ...page.ledger, details: before.details }), without(before));
    // Not paid after all.
    await page.change(soon, { receipts: [], settled: null });
    assert.equal(page.ledger.balances[soon], 30_000);
  });
});

void test("a charge is created, changed, cancelled and removed, and each step goes back", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [first] = page.ledger.enrollments;
    const loose = newCharge({});
    const fee = newCharge({
      kind: "ENROLLMENT_FEE",
      enrollmentId: first!.id,
      description: "Taxa",
    });
    const tuition = newCharge({
      kind: "TUITION",
      enrollmentId: first!.id,
      description: "",
      due: "2026-03-31",
      cents: 30_000,
      own: { lateFee: 700, interest: 900, punctuality: 1_500 },
    });
    const step = async (work: () => Promise<StudentLedger>): Promise<void> => {
      const before = page.ledger;
      await work();
      await assertUndoes(page, before);
    };
    await step(() =>
      page.save({
        enrollments: page.ledger.enrollments,
        charges: [...page.ledger.charges, loose, fee, tuition],
      }),
    );
    assert.deepEqual(page.charge(tuition.id).own, tuition.own);
    await step(() => page.change(loose.id, { cents: 12_000, due: "2026-04-10", past: true }));
    await step(() => page.change(tuition.id, { cents: 25_000, description: "Combinado" }));
    await step(() => page.change(loose.id, { kind: "ENROLLMENT_FEE" }));
    await page.change(loose.id, { kind: "OTHER" });
    await assert.rejects(page.change(fee.id, { kind: "OTHER" }), /muda de tipo/);
    await step(() => page.change(fee.id, { canceled: true }));
    await step(() => page.change(loose.id, { enrollmentId: first!.id }));
    const start = page.ledger;
    await page.receive({ id: loose.id, on: TODAY, cents: 12_000 });
    // Removing a paid charge takes its money too, and undoing brings both back.
    await step(() =>
      page.save({
        enrollments: page.ledger.enrollments,
        charges: page.ledger.charges.filter(({ id }) => id !== loose.id),
      }),
    );
    const back = page.ledger.changes.at(-2)!;
    await assert.rejects(page.revert(back.id), /Desfaça essa primeiro ou volte/);
    await page.revert(back.id, "SINCE");
    assert.deepEqual(without(page.ledger), without(start));
    const order = await scene.tx.order.findUniqueOrThrow({
      where: { id: scene.orderId },
      include: { installments: { orderBy: { sequenceNumber: "asc" } } },
    });
    assert.deepEqual(
      order.installments.map((row) => row.sequenceNumber),
      [1, 2, 3, 4],
    );
    assert.equal(order.principalAmountCents, 115_000);
  });
});

void test("a fixed discount comes before the discount for paying on time", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [, soon] = scene.ids as [string, string];
    const before = page.ledger;
    // R$ 300,00 less R$ 50,00 on any day, less R$ 30,00 on time: R$ 220,00.
    await page.change(soon, {
      own: { discount: 5_000, punctuality: 3_000 },
      discountTitle: "Acerto",
    });
    assert.equal(page.ledger.balances[soon], 25_000);
    const quote = expectedOn(accountOf(page.ledger, page.charge(soon)), TODAY);
    assert.deepEqual([quote.base, quote.punctual, quote.total], [25_000, 3_000, 22_000]);
    const [line] = await scene.service.previewPayments(
      { date: TODAY, items: [{ installmentId: soon }] },
      now,
    );
    assert.equal(line?.line?.quote.settlementCents, 22_000);
    await assertUndoes(page, before);
    await page.receive({ id: soon, on: TODAY, cents: 22_000 });
    assert.equal(page.ledger.balances[soon], 0);
    assert.equal(page.charge(soon).settled?.punctual, 3_000);
  });
});

void test("more time keeps the interest until today, and a corrected date never charged it", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [late] = scene.ids as [string];
    const before = page.ledger;
    const { interest } = expectedOn(accountOf(page.ledger, page.charge(late)), TODAY);
    const due = "2026-02-15";
    await page.change(late, { due, extended: { on: TODAY, owed: interest, from: due } });
    assert.equal(page.ledger.balances[late], 30_000 + interest);
    await assertUndoes(page, before);
    // The day of the agreement was typed wrong: it is still one, now until the other date.
    const later = "2026-02-20";
    await page.change(late, { due: later, extended: { on: TODAY, owed: interest, from: later } });
    assert.equal(page.ledger.balances[late], 30_000 + interest);
    await page.change(late, { due: "2025-12-31", extended: null });
    await page.change(late, { due });
    assert.equal(page.ledger.balances[late], 30_000);
    assert.equal(page.charge(late).extended, null);
  });
});

/** Late fee and interest on the books of a charge, whoever worked them out. */
async function postedFees({ tx }: Scene, installmentId: string): Promise<number> {
  const rows = await tx.installmentAdjustment.findMany({
    where: {
      installmentId,
      OR: [{ chargeOnly: true }, { type: { in: ["INTEREST", "LATE_FEE"] } }],
    },
  });
  return rows.reduce((sum, { amountCents }) => sum + amountCents, 0);
}

for (const { pct, cents, first, second } of [
  { pct: 1.37, cents: 31_357, first: ["2026-01-09", 10_001], second: "2026-01-30" },
  { pct: 2.4999, cents: 28_333, first: ["2026-01-13", 77], second: "2026-01-29" },
  { pct: 0.3333, cents: 100_003, first: ["2026-01-22", 99_999], second: "2026-01-30" },
  { pct: 9.8765, cents: 12_345, first: ["2026-01-02", 12_344], second: "2026-01-27" },
] as { pct: number; cents: number; first: [string, number]; second: string }[])
  void test(`interest of ${pct}% on ${cents} is saved to the cent of the preview, also in parts`, async () => {
    const lines: [string, number][] = [["2025-12-31", cents]];
    await scenario({ ...contract, lines, interestPct: pct }, async (scene) => {
      const page = await ledgerPage(scene);
      const [id] = scene.ids as [string];
      const start = page.ledger;
      const early = expectedOn(accountOf(page.ledger, page.charge(id)), first[0]);
      assert.ok(early.interest > 0);
      await page.receive({ id, on: first[0], cents: first[1], answer: "open" });
      assert.equal(await postedFees(scene, id), early.interest);
      assert.equal(page.ledger.balances[id], cents + early.interest - first[1]);
      const partial = page.ledger;
      const rest = expectedOn(accountOf(page.ledger, page.charge(id)), second);
      // A cent less of what is still owed was never previewed by the server's own function.
      const short = page.paid({ id, on: second, cents: 50, answer: "open" }).wanted;
      const wrong = short.charges.map((row) =>
        row.settled
          ? { ...row, settled: { ...row.settled, pending: row.settled.pending + 1 } }
          : row,
      );
      await assert.rejects(page.save({ ...short, charges: wrong }), /multa e juros .* no sistema/);
      await page.receive({ id, on: second, cents: rest.total });
      assert.equal(page.ledger.balances[id], 0);
      const { settled } = page.charge(id);
      assert.equal(settled!.interest + settled!.lateFee, first[1] + rest.total - cents);
      assert.equal(await postedFees(scene, id), first[1] + rest.total - cents);
      await assertUndoes(page, partial);
      await page.revert(start.changes.at(0)?.id ?? page.ledger.changes[0]!.id, "SINCE");
      assert.deepEqual(without(page.ledger), without(start));
    });
  });

void test("one payment for two charges, each with its own late fee, is one payment", async () => {
  await scenario({ ...contract, interestPct: 1.37 }, async (scene) => {
    const page = await ledgerPage(scene);
    const [late, soon] = scene.ids as [string, string];
    const before = page.ledger;
    const charge = page.charge(late);
    const expected = expectedOn(accountOf(before, charge), TODAY);
    const ids = [randomUUID(), randomUUID()] as const;
    const { ledger } = withSpreadReceipt(before, {
      charge,
      id: ids[0],
      on: TODAY,
      cents: expected.total + 27_000,
      method: "PIX",
      expected,
      withoutFees: false,
      apart: { id: randomUUID(), description: "Multa e juros" },
      targets: [{ chargeId: soon, receiptId: ids[1] }],
    });
    const charges = ledger.charges.map((row) => ({ ...row, extended: row.extended ?? null }));
    await page.save({ enrollments: ledger.enrollments, charges });
    assert.deepEqual([page.ledger.balances[late], page.ledger.balances[soon]], [0, 0]);
    const payment = await scene.tx.paymentEntry.findFirstOrThrow({
      where: { payerId: scene.payerId },
      include: { allocations: true },
    });
    assert.deepEqual(
      [payment.amountCents, payment.allocations.length],
      [expected.total + 27_000, 2],
    );
    assert.equal(await postedFees(scene, late), expected.interest);
    await assertUndoes(page, before);
  });
});

void test("one payment covers another student's charge, and goes back whole or not at all", async () => {
  await scenario(contract, async (scene) => {
    const { studentId, chargeId } = await sibling(scene);
    const page = await ledgerPage(scene);
    const other = await ledgerPage(scene, studentId);
    const [, soon] = scene.ids as [string, string];
    const open = await scene.service.payerOpenCharges({
      studentId: page.studentId,
      payerId: scene.payerId,
      now,
    });
    assert.deepEqual(
      open.map((row) => [row.studentId, row.charge.id, row.enrollment]),
      [[studentId, chargeId, null]],
    );
    const receipt = { id: randomUUID(), on: TODAY, cents: 8_000, method: "PIX" };
    const settled: LedgerCharge["settled"] = {
      punctual: 0,
      lateFee: 0,
      interest: 0,
      forgiven: 0,
      excess: 0,
      pending: 0,
    };
    const { wanted, receiptId } = page.paid({ id: soon, on: TODAY, cents: 27_000 });
    const others = [{ chargeId, version: open[0]!.version, receipt, settled }];
    await assert.rejects(
      page.save(wanted, { others: [{ ...others[0]!, version: "antiga" }] }),
      /de outro aluno mudou/,
    );
    const before = [without(page.ledger), without(other.ledger)];
    const paymentId = randomUUID();
    await page.save(wanted, {
      others,
      payments: [{ id: paymentId, receiptIds: [receiptId, receipt.id], thirdPartyName: "Tia" }],
    });
    await other.reload();
    assert.equal(other.ledger.balances[chargeId], 0);
    const { fullName } = await scene.tx.student.findUniqueOrThrow({
      where: { id: page.studentId },
    });
    assert.deepEqual(other.ledger.details.payments[receipt.id]?.registeredIn, {
      studentId: page.studentId,
      studentName: fullName,
    });
    assert.equal(page.ledger.details.payments[receiptId]?.registeredIn, null);
    // The lists read several students at once, and where the money was registered with them.
    const studentIds = [page.studentId, studentId];
    const together = await readStudentLedgers(scene.tx, { studentIds, now });
    assert.deepEqual(
      new Map(together.map((ledger) => [ledger.studentId, ledger])),
      new Map([page.ledger, other.ledger].map((ledger) => [ledger.studentId, ledger])),
    );
    const payment = await scene.tx.paymentEntry.findUniqueOrThrow({
      where: { id: paymentId },
      include: { allocations: true },
    });
    assert.deepEqual(
      [payment.amountCents, payment.allocations.length, payment.thirdPartyName],
      [35_000, 2, "Tia"],
    );
    const change = lastChange(page.ledger);
    await page.revert(change);
    await other.reload();
    assert.deepEqual([without(page.ledger), without(other.ledger)], before);
    await page.revert(change);
    await other.reload();
    await other.change(chargeId, { description: "Mudou depois" });
    await assert.rejects(page.revert(change), /de outro aluno e do mesmo pagamento, mudou depois/);
  });
});

void test("an amount the books do not confirm is refused, with the difference", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [late] = scene.ids as [string];
    const due = "2026-02-15";
    await assert.rejects(
      page.change(late, { due, extended: { on: TODAY, owed: 1, from: due } }),
      /Nada foi salvo: .*Mensalidade de 15\/02\/2026: prazo dado/,
    );
  });
});

void test("a part of a shared payment is removed on the page of whoever it is for", async () => {
  await scenario(contract, async (scene) => {
    const { studentId, chargeId } = await sibling(scene);
    const page = await ledgerPage(scene);
    const other = await ledgerPage(scene, studentId);
    const [, soon] = scene.ids as [string, string];
    const [open] = await scene.service.payerOpenCharges({
      studentId: page.studentId,
      payerId: scene.payerId,
      now,
    });
    const nothing = { punctual: 0, lateFee: 0, interest: 0, forgiven: 0, excess: 0, pending: 0 };
    const receipt = { id: randomUUID(), on: TODAY, cents: 8_000, method: "PIX" };
    const { wanted } = page.paid({ id: soon, on: TODAY, cents: 27_000 });
    const others = [{ chargeId, version: open!.version, receipt, settled: nothing }];
    await page.save(wanted, { others });
    const shared = lastChange(page.ledger);
    await other.reload();
    await other.change(chargeId, { receipts: [], settled: null });
    assert.equal(other.ledger.balances[chargeId], 8_000);
    await page.reload();
    assert.equal(page.ledger.balances[soon], 0);
    await assert.rejects(page.revert(shared), /acerte primeiro no financeiro dele/);
    await other.revert(lastChange(other.ledger));
    assert.equal(other.ledger.balances[chargeId], 0);
    await page.reload();
    await page.revert(shared);
    await other.reload();
    assert.equal(other.ledger.balances[chargeId], 8_000);
  });
});

void test("a save whose answer was lost is found by its command", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    const { studentId } = page;
    const commandId = randomUUID();
    const { service } = scene;
    assert.deepEqual(await service.studentLedgerCommand({ studentId, commandId }), {
      saved: false,
    });
    await page.receive({ id, on: TODAY, cents: 10_000 }, { commandId });
    assert.deepEqual(await service.studentLedgerCommand({ studentId, commandId }), { saved: true });
    const other = { studentId: randomUUID(), commandId };
    assert.deepEqual(await service.studentLedgerCommand(other), { saved: false });
  });
});

void test("late fee and interest of a receipt are corrected without changing its money", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    for (const earlier of [0, 5_000]) {
      if (earlier > 0) await page.receive({ id, on: "2026-01-10", cents: earlier });
      const last = earlier > 0 ? 7_000 : 4_000;
      await page.receive({ id, on: TODAY, cents: last, lateFee: 300 });
      const received = page.ledger;
      const { settled, receipts } = page.charge(id);
      const total = settled!.lateFee + settled!.interest;
      for (const lateFee of [200, 300, 0]) {
        const before = page.ledger;
        const wanted = { ...settled!, lateFee, interest: total - lateFee };
        await page.change(id, { settled: wanted });
        assert.deepEqual(page.charge(id).settled, wanted);
        assert.deepEqual(page.charge(id).receipts, receipts);
        assert.deepEqual(page.ledger.balances, received.balances);
        await assertUndoes(page, before);
      }
      if (earlier > 0) {
        // That much interest came with the earlier receipt, which stays as it is.
        const beyond = { ...settled!, lateFee: total - 50, interest: 50 };
        await scene.tx.$executeRaw`SAVEPOINT beyond`;
        await assert.rejects(page.change(id, { settled: beyond }), /Retire o recebimento/);
        await scene.tx.$executeRaw`ROLLBACK TO SAVEPOINT beyond`;
        await page.reload();
      }
      await page.revert(lastChange(received), "SINCE");
    }
  });
});

/** Two receipts, each with its part of the interest. */
async function twoReceipts(page: LedgerPage, id: string): Promise<void> {
  await page.receive({ id, on: "2026-01-10", cents: 5_000 });
  await page.receive({ id, on: TODAY, cents: 7_000, lateFee: 300 });
}
const bookedWith = (
  { timelines }: StudentLedger,
  { id, receiptId }: { id: string; receiptId: string },
): object[] => {
  const { payments, postedInterest, chargeAdjustments } = timelines[id]!;
  return [payments, postedInterest, chargeAdjustments].map((rows) =>
    rows.filter((row) => row.sourceId === receiptId),
  );
};

void test("correcting the second receipt leaves the first as it was booked, on later days too", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    await twoReceipts(page, id);
    const before = page.ledger;
    const { settled, receipts } = page.charge(id);
    const [first] = receipts;
    const { lateFee, interest } = settled!;
    const wanted = { ...settled!, lateFee: lateFee + 100, interest: interest - 100 };
    await page.change(id, { settled: wanted });
    assert.deepEqual(page.charge(id).settled, wanted);
    assert.deepEqual(pricesOf(page.ledger), pricesOf(before));
    const booked = { id, receiptId: first!.id };
    assert.deepEqual(bookedWith(page.ledger, booked), bookedWith(before, booked));
    await assertUndoes(page, before);
  });
});

void test("another amount and another split in one save cost the same as one after the other", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const [id] = scene.ids as [string];
    await twoReceipts(page, id);
    const before = page.ledger;
    const edited = editCharge(before, {
      id,
      fields: { cents: 28_000 },
      reading: "wrong",
      today: TODAY,
    }).ledger;
    const charge = edited.charges.find((row) => row.id === id)!;
    const settled = {
      ...charge.settled!,
      lateFee: charge.settled!.lateFee + 100,
      interest: charge.settled!.interest - 100,
    };
    await page.change(id, { ...charge, extended: charge.extended ?? null });
    const alone = pricesOf(page.ledger);
    assert.notDeepEqual(alone, pricesOf(before));
    await page.change(id, { settled });
    assert.deepEqual(pricesOf(page.ledger), alone);
    await page.revert(lastChange(page.ledger));
    await page.revert(page.ledger.changes.findLast(({ undone }) => !undone)!.id);
    assert.deepEqual(without(page.ledger), without(before));
    await page.change(id, { ...charge, extended: charge.extended ?? null, settled });
    assert.deepEqual(page.charge(id).settled, settled);
    assert.deepEqual(pricesOf(page.ledger), alone);
    await assertUndoes(page, before);
  });
});
