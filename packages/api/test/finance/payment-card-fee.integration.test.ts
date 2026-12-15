import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { db, Prisma } from "@lazuli/db";
import { cardFeeQuote } from "@lazuli/domain";
import { paymentOperationSchema, type PaymentCardFee } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { ADMIN, caller, ensureAdminUser } from "../support/finance-test-support.js";
import {
  cleanPaymentOperations,
  confirmPaymentCommand,
  PAYMENT_NOW,
  paymentCommand,
  paymentFixture,
} from "../support/payment-operation.js";

const PREFIX = "Payment card fee integration ";
const PAID_ON = "2026-01-31";
const BOOK_CENTS = 73_440;
type Command = Awaited<ReturnType<typeof paymentCommand>>;
type Receipt = Command["receipts"][number];

void before(ensureAdminUser);
void after(async () => {
  const paymentEntry = { payer: { name: { startsWith: PREFIX } } };
  await db.paymentReversalAllocation.deleteMany({ where: { reversal: { paymentEntry } } });
  await db.paymentReversal.deleteMany({ where: { paymentEntry } });
  await cleanPaymentOperations(PREFIX);
});

/** A book still to be paid, with the fee agreed at enrollment when there is one. */
async function book(payerId: string, agreed?: { pct: number; times: number }): Promise<string> {
  const order = await db.order.create({
    data: {
      payerId,
      kind: "MATERIAL",
      principalAmountCents: BOOK_CENTS,
      startDate: new Date(PAID_ON),
      dueDay: 10,
      installments: {
        create: {
          sequenceNumber: 1,
          dueDate: new Date(PAID_ON),
          amountCents: BOOK_CENTS,
          ...(agreed && {
            plannedMethod: "CREDIT",
            plannedExternalInstallments: agreed.times,
            plannedCardFeePct: agreed.pct,
            plannedCardFeeCents: 8_160,
          }),
        },
      },
    },
    include: { installments: true },
  });
  return order.installments[0]!.id;
}

async function credit(
  charge: { installmentId: string; payerId: string; amountCents?: number },
  cardFee?: PaymentCardFee,
): Promise<Command> {
  const command = await paymentCommand({ ...charge, date: PAID_ON });
  const receipts = command.receipts.map((receipt) => ({
    ...receipt,
    externalInstallments: 6,
    ...(cardFee && { cardFee }),
  }));
  return { ...command, method: "CREDIT", receipts };
}
const only = (command: Command): Receipt => {
  const [receipt] = command.receipts;
  assert.ok(receipt);
  return receipt;
};
const stored = (commandId: string): ReturnType<typeof db.paymentEntry.findUniqueOrThrow> =>
  db.paymentEntry.findUniqueOrThrow({ where: { commandId } });

async function balance(installmentId: string): Promise<number | undefined> {
  const [row] = await finance(db, ADMIN.id).previewPayments(
    { date: PAID_ON, items: [{ installmentId }] },
    PAYMENT_NOW,
  );
  return row?.line?.quote.balanceCents;
}

void it("suggests the agreed fee and the configured rates on books only", async () => {
  const tuition = await paymentFixture(PREFIX);
  const agreed = await book(tuition.payerId, { pct: 10, times: 6 });
  const open = await book(tuition.payerId);
  await db.financeSettings.update({
    where: { id: "singleton" },
    data: { materialCardFeeRates: { "1": 2.39, "6": 11.5 } },
  });
  const rows = await finance(db, ADMIN.id).previewPayments(
    {
      date: PAID_ON,
      items: [tuition.installmentId, agreed, open].map((installmentId) => ({ installmentId })),
    },
    PAYMENT_NOW,
  );
  // The next contracts quote their books with the fixture's own settings.
  await db.financeSettings.update({
    where: { id: "singleton" },
    data: { materialCardFeeRates: Prisma.DbNull },
  });
  const configured = { "1": 2.39, "6": 11.5 };
  assert.deepEqual(
    rows.map((row) => row.cardFee),
    [undefined, { agreed: { pct: 10, times: 6 }, configured }, { agreed: null, configured }],
  );
});

void it("keeps the receipt nominal and the fee beside it, whoever bears it", async () => {
  const { payerId } = await paymentFixture(PREFIX);
  const byStudent = await book(payerId);
  const bySchool = await book(payerId);
  const student = await credit(
    { installmentId: byStudent, payerId },
    { pct: 10, bearer: "STUDENT", feeCents: 8_160 },
  );
  const school = await credit(
    { installmentId: bySchool, payerId },
    { pct: 10, bearer: "SCHOOL", feeCents: 7_344 },
  );
  await confirmPaymentCommand(student);
  await confirmPaymentCommand(school);
  const [replay] = await confirmPaymentCommand(student);
  for (const [command, fee, bearer] of [
    [student, 8_160, "STUDENT"],
    [school, 7_344, "SCHOOL"],
  ] as const) {
    const entry = await stored(only(command).commandId);
    assert.equal(entry.amountCents, BOOK_CENTS);
    assert.equal(entry.cardFeeCents, fee);
    assert.equal(entry.cardFeeBearer, bearer);
    assert.equal(entry.cardFeePct?.toNumber(), 10);
  }
  const original = await stored(only(student).commandId);
  assert.equal(replay?.id, original.id);
  assert.equal(await db.paymentEntry.count({ where: { payerId } }), 2);
  assert.equal(await balance(byStudent), 0);
  assert.equal(await balance(bySchool), 0);
});

void it("rounds the fee of a partial receipt to the cent and leaves the rest open", async () => {
  const { payerId } = await paymentFixture(PREFIX);
  const installmentId = await book(payerId);
  const part = { installmentId, payerId, amountCents: 333 };
  const command = await credit(part, { pct: 11.5, bearer: "SCHOOL", feeCents: 38 });
  await confirmPaymentCommand(command);
  const entry = await stored(only(command).commandId);
  assert.equal(entry.cardFeeCents, 38);
  assert.equal(await balance(installmentId), BOOK_CENTS - 333);
});

void it("refuses a fee that is missing, different or out of place", async () => {
  const tuition = await paymentFixture(PREFIX);
  const { payerId } = tuition;
  const installmentId = await book(payerId);
  const fee = { pct: 10, bearer: "STUDENT", feeCents: 8_160 } as const;
  const charge = { installmentId, payerId };
  await assert.rejects(confirmPaymentCommand(await credit(charge)), /Informe a taxa do cartão/u);
  await assert.rejects(
    confirmPaymentCommand(await credit(charge, { ...fee, feeCents: 8_159 })),
    /taxa do cartão mudou/u,
  );
  const cash = await credit(charge, fee);
  const { externalInstallments: _times, ...receipt } = only(cash);
  await assert.rejects(
    confirmPaymentCommand({ ...cash, method: "DEBIT", receipts: [receipt] }),
    /só existe para livros pagos no crédito/u,
  );
  await assert.rejects(
    confirmPaymentCommand(await credit(tuition, fee)),
    /só existe para livros pagos no crédito/u,
  );
  assert.equal(await db.paymentEntry.count({ where: { payerId } }), 0);
  for (const pct of [-1, 100, 10.000_01]) {
    const command = await credit(charge, { ...fee, pct });
    assert.equal(paymentOperationSchema.safeParse(command).success, false, String(pct));
  }
});

void it("charges each payer the fee of their own books, never of the tuition", async () => {
  const first = await paymentFixture(PREFIX);
  const second = await paymentFixture(PREFIX);
  const firstBook = await book(first.payerId);
  const secondBook = await book(second.payerId);
  const tuition = only(await credit(first));
  const mixed = only(
    await credit(
      { installmentId: firstBook, payerId: first.payerId },
      { pct: 10, bearer: "STUDENT", feeCents: 8_160 },
    ),
  );
  const other = only(
    await credit(
      { installmentId: secondBook, payerId: second.payerId },
      { pct: 5, bearer: "SCHOOL", feeCents: 3_672 },
    ),
  );
  await confirmPaymentCommand({
    operationId: randomUUID(),
    date: PAID_ON,
    method: "CREDIT",
    receipts: [
      {
        ...mixed,
        amountCents: mixed.amountCents + tuition.amountCents,
        allocations: [...mixed.allocations, ...tuition.allocations],
      },
      other,
    ],
  });
  const entries = await Promise.all([stored(mixed.commandId), stored(other.commandId)]);
  assert.deepEqual(
    entries.map((entry) => [entry.payerId, entry.amountCents, entry.cardFeeCents]),
    [
      [first.payerId, BOOK_CENTS + tuition.amountCents, 8_160],
      [second.payerId, BOOK_CENTS, 3_672],
    ],
  );
});

void it("returns the fee with the books, in parts that add up to the whole", async () => {
  const tuition = await paymentFixture(PREFIX);
  const { payerId } = tuition;
  const installmentId = await book(payerId);
  const fee = { pct: 10, bearer: "STUDENT", feeCents: 8_160 } as const;
  const command = await credit({ installmentId, payerId }, fee);
  const monthly = only(await credit(tuition));
  const receipt = only(command);
  await confirmPaymentCommand({
    ...command,
    receipts: [
      {
        ...receipt,
        amountCents: receipt.amountCents + monthly.amountCents,
        allocations: [...receipt.allocations, ...monthly.allocations],
      },
    ],
  });
  const entry = await stored(receipt.commandId);
  const allocations = await db.paymentAllocation.findMany({ where: { paymentEntryId: entry.id } });
  let available = entry.amountCents;
  const refund = async (target: string, amountCents: number): Promise<string> => {
    const allocation = allocations.find((row) => row.installmentId === target);
    assert.ok(allocation);
    const { id } = await caller().finance.reversePayment({
      commandId: randomUUID(),
      paymentEntryId: entry.id,
      kind: "REFUND",
      occurredOn: new Date("2026-02-15T00:00:00.000Z"),
      refundMethod: "PIX",
      seenAvailableCents: available,
      allocations: [{ paymentAllocationId: allocation.id, amountCents }],
    });
    available -= amountCents;
    return id;
  };
  const steps = [
    await refund(tuition.installmentId, 1_000),
    await refund(installmentId, 24_481),
    await refund(installmentId, 48_959),
  ];
  const options = await caller().finance.paymentReversalOptions({ paymentEntryId: entry.id });
  assert.deepEqual(options.cardFee, {
    bearer: "STUDENT",
    feeCents: 8_160,
    booksCents: BOOK_CENTS,
    reversedCents: BOOK_CENTS,
  });
  assert.deepEqual(
    steps.map((id) => options.reversals.find((row) => row.id === id)?.cardFeeCents),
    [0, 2_720, 5_440],
  );
  // The receipt itself is never rewritten, and the book is owed again at its nominal price.
  const unchanged = await stored(receipt.commandId);
  assert.equal(unchanged.cardFeeCents, 8_160);
  const [reopened] = await finance(db, ADMIN.id).previewPayments(
    { date: "2026-02-15", items: [{ installmentId }] },
    PAYMENT_NOW,
  );
  assert.equal(reopened?.line?.quote.balanceCents, BOOK_CENTS);
});

void it("refuses a second return made over a receipt that has already changed", async () => {
  const { payerId } = await paymentFixture(PREFIX);
  const installmentId = await book(payerId);
  const fee = { pct: 10, bearer: "STUDENT", feeCents: 8_160 } as const;
  const command = await credit({ installmentId, payerId }, fee);
  await confirmPaymentCommand(command);
  const entry = await stored(only(command).commandId);
  const options = (): ReturnType<ReturnType<typeof caller>["finance"]["paymentReversalOptions"]> =>
    caller().finance.paymentReversalOptions({ paymentEntryId: entry.id });
  const seen = await options();
  const part = (): Parameters<ReturnType<typeof caller>["finance"]["reversePayment"]>[0] => ({
    commandId: randomUUID(),
    paymentEntryId: entry.id,
    kind: "CANCELLATION",
    seenAvailableCents: seen.availableAmountCents,
    allocations: [{ paymentAllocationId: seen.allocations[0]!.id, amountCents: 500 }],
  });
  const first = part();
  const done = await caller().finance.reversePayment(first);
  await assert.rejects(caller().finance.reversePayment(part()), /mudou em outra tela/u);
  // A page open since before this check says nothing about what it showed.
  const { seenAvailableCents: _seen, ...unseen } = part();
  await assert.rejects(caller().finance.reversePayment(unseen), /Atualize a página/u);
  // Recovering the first one is not a new return.
  const replay = await caller().finance.reversePayment(first);
  assert.equal(replay.id, done.id);
  const { reversals } = await options();
  assert.equal(reversals.length, 1);
});

void it("refuses books in credit without a fee on every way of registering", async () => {
  const { payerId } = await paymentFixture(PREFIX);
  const installmentId = await book(payerId);
  await assert.rejects(
    caller().finance.registerPayment({
      commandId: randomUUID(),
      payerId,
      date: new Date(PAID_ON),
      method: "CREDIT",
      amountCents: BOOK_CENTS,
      allocations: [{ installmentId, amountCents: BOOK_CENTS }],
    }),
    /Informe a taxa do cartão/u,
  );
});

type Terms = Parameters<ReturnType<typeof caller>["finance"]["addContractMaterial"]>[0]["material"];

/** A contract ready to buy a book of R$ 90,00 already received, with 10% for the card. */
async function bookSale(): Promise<{
  contractId: string;
  sell: (terms: Pick<Terms, "payment" | "receivedMethod">) => Promise<{ orderId: string }>;
}> {
  const { contractId } = await paymentFixture(PREFIX);
  const { material } = await db.order.findFirstOrThrow({
    where: { contractId, kind: "MATERIAL" },
    select: { material: { select: { stage: { select: { trackId: true } } } } },
  });
  assert.ok(material);
  const stage = await db.stage.create({
    data: { trackId: material.stage.trackId, name: "Next", internalCode: "T2", sequence: 2 },
  });
  const price = await caller().finance.readMaterialPrice();
  assert.ok(price);
  const { cashCents, version } = price.adult;
  const card = cardFeeQuote({ priceCents: cashCents, cardFeePct: 10, bearer: "STUDENT" });
  return {
    contractId,
    sell: (terms) =>
      caller().finance.addContractMaterial({
        commandId: randomUUID(),
        contractId,
        firstDueDate: PAID_ON,
        material: {
          ...terms,
          stageIds: [stage.id],
          category: "ADULT",
          installmentCount: 1,
          quoteVersion: version,
          priceOverrideCents: 9_000,
          ...(terms.payment === "INSTALLMENTS" && { cardFeeOverridePct: 10 }),
          expectedTotalCents: terms.payment === "INSTALLMENTS" ? card.chargedCents : cashCents,
        },
      }),
  };
}

/** The sale, as the contract shows it, and the receipt, as the payments show it. */
async function soldAndReceived(orderId: string): Promise<{
  entry: Awaited<ReturnType<typeof db.paymentEntry.findFirstOrThrow>>;
  fees: { charged: number | null; sale: number | null; received: number; receipt: number };
}> {
  const sale = await db.materialOrder.findUniqueOrThrow({ where: { orderId } });
  const entry = await db.paymentEntry.findFirstOrThrow({
    where: { allocations: { some: { installment: { orderId } } } },
  });
  const fees = {
    charged: sale.chargedAmountCents,
    sale: sale.cardFeeCents,
    received: entry.amountCents,
    receipt: entry.cardFeeCents,
  };
  return { entry, fees };
}

void it("keeps the fee of a book sold as already received in credit, and returns it", async () => {
  const { sell } = await bookSale();
  const { orderId } = await sell({ payment: "INSTALLMENTS", receivedMethod: "CREDIT" });
  const { entry, fees } = await soldAndReceived(orderId);
  assert.deepEqual(fees, { charged: 10_000, sale: 1_000, received: 9_000, receipt: 1_000 });
  assert.equal(entry.cardFeePct?.toNumber(), 10);
  assert.equal(entry.cardFeeBearer, "STUDENT");
  const options = await caller().finance.paymentReversalOptions({ paymentEntryId: entry.id });
  await caller().finance.reversePayment({
    commandId: randomUUID(),
    paymentEntryId: entry.id,
    kind: "CANCELLATION",
    seenAvailableCents: options.availableAmountCents,
    allocations: [{ paymentAllocationId: options.allocations[0]!.id, amountCents: 9_000 }],
  });
  const after = await caller().finance.paymentReversalOptions({ paymentEntryId: entry.id });
  assert.equal(after.reversals[0]?.cardFeeCents, 1_000);
});

void it("has no card fee in the sale or in the receipt of a book received in another method", async () => {
  const { contractId, sell } = await bookSale();
  const saved = (): Promise<number[]> =>
    Promise.all([
      db.materialOrder.count({ where: { order: { contractId } } }),
      db.paymentEntry.count({
        where: { allocations: { some: { installment: { order: { contractId } } } } },
      }),
    ]);
  const before = await saved();
  await assert.rejects(
    sell({ payment: "INSTALLMENTS", receivedMethod: "PIX" }),
    /preço no cartão só vale para livro recebido no crédito/u,
  );
  assert.deepEqual(await saved(), before);
  const { orderId } = await sell({ payment: "CASH", receivedMethod: "PIX" });
  const { entry, fees } = await soldAndReceived(orderId);
  assert.deepEqual(fees, { charged: 9_000, sale: 0, received: 9_000, receipt: 0 });
  assert.equal(entry.cardFeeBearer, null);
});

void it("keeps the total of the card slip when the cents do not come back the same", async () => {
  const { payerId } = await paymentFixture(PREFIX);
  const charge = { installmentId: await book(payerId), payerId, amountCents: 9_004 };
  const fee = (feeCents: number): Promise<Command> =>
    credit(charge, { pct: 10, bearer: "STUDENT", feeCents });
  // R$ 100,05 on the slip leaves R$ 90,04; R$ 90,04 alone would ask for R$ 100,04.
  await assert.rejects(confirmPaymentCommand(await fee(1_002)), /A taxa do cartão mudou/u);
  const command = await fee(1_001);
  await confirmPaymentCommand(command);
  const entry = await stored(only(command).commandId);
  assert.equal(entry.amountCents + entry.cardFeeCents, 10_005);
});
