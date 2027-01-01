import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createCaller } from "@lazuli/api";
import { db } from "@lazuli/db";
import { ADMIN, contextFor, ensureAdminUser } from "../support/finance-test-support.js";
import { scenario, type Scene } from "../support/restructure-scenario.js";

/**
 * Every reader of what is still held from a receipt, over the same installments. The amounts are
 * worked out by hand, so a reader that changes its own rule shows here and not as a total.
 */
void before(ensureAdminUser);
void after(() => db.$disconnect());

const NOW = new Date("2026-02-10T12:00:00Z");
const TODAY = "2026-02-10";
const PRICE = 10_000;
const LATE_FEE = 200;
type Reversal = {
  kind: "CANCELLATION" | "REFUND";
  cents: number;
  on?: string;
  /** Taken out by a correction of the receipt. */
  excluded?: boolean;
};
type Case = {
  paid: number;
  reversals: Reversal[];
  waived?: boolean;
  /** Came in with the receipt of the first case. */
  credit?: boolean;
  /** Late fee charged by the receipt and left on the installment after its cancellation. */
  leftFee?: number;
  /** Still held from the receipt, and what is left to collect. */
  held: number;
  owed: number;
};
const CASES = {
  untouched: { paid: 4_000, reversals: [], held: 4_000, owed: 6_000 },
  "cancelled in part": {
    paid: 4_000,
    reversals: [{ kind: "CANCELLATION", cents: 1_500 }],
    held: 2_500,
    owed: 7_500,
  },
  "cancelled in full": {
    paid: 4_000,
    reversals: [
      { kind: "CANCELLATION", cents: 1_500 },
      { kind: "CANCELLATION", cents: 2_500 },
    ],
    held: 0,
    owed: PRICE,
  },
  "excluded reversal": {
    paid: 4_000,
    reversals: [{ kind: "CANCELLATION", cents: 4_000, excluded: true }],
    held: 4_000,
    owed: 6_000,
  },
  "refunded after today": {
    paid: 4_000,
    reversals: [{ kind: "REFUND", cents: 1_000, on: "2026-02-15" }],
    held: 3_000,
    owed: 7_000,
  },
  waived: {
    paid: 4_000,
    reversals: [{ kind: "CANCELLATION", cents: 1_000 }],
    waived: true,
    held: 3_000,
    owed: 0,
  },
  credit: {
    paid: 2_000,
    reversals: [{ kind: "CANCELLATION", cents: 500 }],
    credit: true,
    held: 1_500,
    owed: 8_500,
  },
  "leftover late fee": {
    paid: 10_500,
    reversals: [{ kind: "CANCELLATION", cents: 10_500 }],
    leftFee: 500,
    held: 0,
    owed: PRICE,
  },
  settled: { paid: PRICE, reversals: [], held: PRICE, owed: 0 },
  "settled and one cent back": {
    paid: PRICE,
    reversals: [{ kind: "REFUND", cents: 1, on: "2026-01-20" }],
    held: 9_999,
    owed: 1,
  },
} satisfies Record<string, Case>;
type Name = keyof typeof CASES;
const NAMES = Object.keys(CASES) as Name[];
const entry = (name: Name): Case => CASES[name];

type Receipt = { paymentEntryId: string; allocationId: string };
type Books = { ids: Record<Name, string>; receipts: Record<Name, Receipt> };

async function reverse(
  { tx }: Scene,
  { receipt, ...reversal }: Reversal & { receipt: Receipt },
): Promise<void> {
  const commandId = randomUUID();
  await tx.paymentReversal.create({
    data: {
      commandId,
      commandFingerprint: commandId,
      paymentEntryId: receipt.paymentEntryId,
      kind: reversal.kind,
      occurredOn: new Date(reversal.on ?? "2026-01-10"),
      amountCents: reversal.cents,
      createdById: ADMIN.id,
      ...(reversal.excluded && { deletedAt: NOW }),
      allocations: {
        create: { paymentAllocationId: receipt.allocationId, amountCents: reversal.cents },
      },
    },
  });
}

async function receive(
  { tx, payerId }: Scene,
  input: { installmentId: string; on: string; method: "PIX" | "CASH" },
): Promise<Receipt> {
  const { installmentId, on, method } = input;
  const amountCents = 4_000;
  const { id, allocations } = await tx.paymentEntry.create({
    data: {
      payerId,
      date: new Date(on),
      method,
      amountCents,
      allocations: { create: { installmentId, amountCents } },
    },
    include: { allocations: true },
  });
  return { paymentEntryId: id, allocationId: allocations[0]!.id };
}

async function book(scene: Scene): Promise<Books> {
  const { tx, payerId } = scene;
  await tx.contract.update({
    where: { id: scene.contractId },
    data: { fixedLateFeeCents: LATE_FEE },
  });
  const ids = Object.fromEntries(NAMES.map((name, index) => [name, scene.ids[index]!])) as Record<
    Name,
    string
  >;
  const receipts: Partial<Record<Name, Receipt>> = {};
  for (const name of NAMES) {
    const { paid, reversals, waived, credit, leftFee } = entry(name);
    const allocation = {
      installmentId: ids[name],
      amountCents: paid,
      ...(credit && { creditFromId: ids.untouched }),
    };
    const shared = credit ? receipts.untouched : undefined;
    const entered =
      shared ??
      (await tx.paymentEntry.create({
        data: { payerId, date: new Date("2026-01-05"), method: "PIX", amountCents: paid },
      }));
    const paymentEntryId = "paymentEntryId" in entered ? entered.paymentEntryId : entered.id;
    if (shared)
      await tx.paymentEntry.update({
        where: { id: paymentEntryId },
        data: { amountCents: { increment: paid } },
      });
    const { id: allocationId } = await tx.paymentAllocation.create({
      data: { ...allocation, paymentEntryId },
    });
    const receipt = { paymentEntryId, allocationId };
    receipts[name] = receipt;
    for (const reversal of reversals) await reverse(scene, { receipt, ...reversal });
    if (waived)
      await tx.installment.update({
        where: { id: ids[name] },
        data: { waivedAt: NOW, waivedReason: "Isenta" },
      });
    if (leftFee)
      await tx.installmentAdjustment.create({
        data: {
          installmentId: ids[name],
          type: "LATE_FEE",
          role: "RECEIPT_LATE_FEE",
          amountCents: leftFee,
          paymentAllocationId: allocationId,
        },
      });
  }
  return { ids, receipts: receipts as Record<Name, Receipt> };
}

/** The rows of a reader by the name of the case, so a difference says which one it is. */
function byName<Row, Told>(
  { ids }: Books,
  input: { rows: Row[]; id: (row: Row) => string; tell: (row: Row) => Told },
): Partial<Record<Name, Told>> {
  const rows = new Map(input.rows.map((row) => [input.id(row), row]));
  return Object.fromEntries(
    NAMES.flatMap((name) => {
      const row = rows.get(ids[name]);
      return row === undefined ? [] : [[name, input.tell(row)]];
    }),
  );
}
function expected<Told>(
  tell: (row: Case) => Told,
  which: (row: Case) => boolean = () => true,
): Partial<Record<Name, Told>> {
  return Object.fromEntries(
    NAMES.filter((name) => which(entry(name))).map((name) => [name, tell(entry(name))]),
  );
}
const paidAndOwed = ({ held, owed }: Case): number[] => [held, owed];
const isOpen = ({ owed }: Case): boolean => owed > 0;

async function booked(work: (scene: Scene, books: Books) => Promise<void>): Promise<void> {
  const lines = NAMES.map((): [string, number] => ["2025-12-15", PRICE]);
  await scenario({ lines }, async (scene) => work(scene, await book(scene)));
}

void test("the lists and the contract agree on what is held and what is owed", async () => {
  await booked(async (scene, books) => {
    const { service, contractId, orderId } = scene;
    const list = await service.installments({ view: "all", page: 1, pageSize: 50 }, NOW);
    assert.ok("rows" in list);
    assert.deepEqual(
      byName(books, {
        rows: list.rows,
        id: (row) => row.installmentId,
        tell: (row) => [row.paidAmountCents, row.collectibleBalanceCents],
      }),
      expected(paidAndOwed),
    );
    const { rows } = await service.contractInstallments({ orderId, now: NOW });
    assert.deepEqual(
      byName(books, {
        rows,
        id: (row) => row.installmentId,
        tell: (row) => [row.paidAmountCents, row.collectibleBalanceCents, row.hasPayments],
      }),
      expected((row) => [...paidAndOwed(row), row.held > 0]),
    );
    const { orders, financialSummary } = await service.readContract(contractId, NOW);
    assert.deepEqual(
      byName(books, {
        rows: orders.flatMap((order) => order.installments),
        id: (row) => row.id,
        tell: (row) => [row.paidCents, row.balanceCents],
      }),
      expected(paidAndOwed),
    );
    assert.equal(financialSummary.overdueCents, 55_001);
  });
});

void test("a settled charge names only the receipts that still hold money", async () => {
  await booked(async (scene, { ids }) => {
    const installmentId = ids.settled;
    const named = async (): Promise<string[] | undefined> => {
      const list = await scene.service.installments({ view: "paid", page: 1, pageSize: 50 }, NOW);
      assert.ok("rows" in list);
      return list.rows.find((row) => row.installmentId === installmentId)?.paymentMethodNames;
    };
    const wrong = await receive(scene, { installmentId, on: "2026-01-06", method: "CASH" });
    await reverse(scene, { receipt: wrong, kind: "CANCELLATION", cents: 3_999 });
    assert.deepEqual(await named(), ["Dinheiro", "Pix"]);
    await reverse(scene, { receipt: wrong, kind: "CANCELLATION", cents: 1 });
    assert.deepEqual(await named(), ["Pix"]);
  });
});

void test("negotiating and ending the contract count the same money", async () => {
  await booked(async (scene, books) => {
    const { service, contractId } = scene;
    const paid = (rows: { id: string; paidCents: number }[]): object =>
      byName(books, { rows, id: (row) => row.id, tell: (row) => row.paidCents });
    const renegotiation = await service.renegotiationOptions(contractId, NOW);
    assert.deepEqual(
      paid(renegotiation.lines),
      expected(({ held }) => held, isOpen),
    );
    const termination = await service.previewTermination(contractId, NOW);
    assert.deepEqual(
      paid(termination.lines),
      expected(({ held }) => held, isOpen),
    );
  });
});

void test("each receipt tells what is left of it", async () => {
  await booked(async ({ tx }, { ids, receipts }) => {
    const caller = createCaller({ ...contextFor(ADMIN, NOW), db: tx as typeof tx & typeof db });
    for (const name of NAMES) {
      const { paid, held } = entry(name);
      const { paymentEntryId, allocationId } = receipts[name];
      const { rows } = await caller.finance.installmentPayments({ installmentId: ids[name] });
      assert.deepEqual(
        rows.map((row) => [row.originalAmountCents, row.amountCents]),
        [[paid, held]],
        name,
      );
      const options = await caller.finance.paymentReversalOptions({ paymentEntryId });
      const line = options.allocations.find((row) => row.id === allocationId);
      assert.deepEqual([line?.originalAmountCents, line?.availableAmountCents], [paid, held], name);
      assert.equal(options.unallocatedAmountCents, 0, name);
    }
  });
});

void test("the late fee is suggested only while something is owed", async () => {
  await booked(async ({ service }, books) => {
    const rows = await service.previewPayments(
      { date: TODAY, items: NAMES.map((name) => ({ installmentId: books.ids[name] })) },
      NOW,
    );
    assert.deepEqual(
      byName(books, {
        rows,
        id: (row) => row.installmentId,
        tell: (row) => row.suggestedLateFee?.cents ?? 0,
      }),
      // A waived one is not received again, so nobody asked this rule to leave it out.
      expected(({ held }) => (held < PRICE ? LATE_FEE : 0)),
    );
  });
});

void test("a charge outside a contract takes what is owed and not a cent more", async () => {
  await booked(async ({ tx, service, orderId, payerId }, { ids }) => {
    await tx.order.update({ where: { id: orderId }, data: { contractId: null, payerId } });
    const pay = async (name: Name, amountCents: number): Promise<void> => {
      await service.registerPayment({
        commandId: randomUUID(),
        payerId,
        date: new Date(TODAY),
        method: "PIX",
        amountCents,
        allocations: [{ installmentId: ids[name], amountCents }],
      });
    };
    for (const name of NAMES.filter((key) => isOpen(entry(key)))) {
      const { owed } = entry(name);
      await assert.rejects(pay(name, owed + 1), /saldo/iu, name);
      await pay(name, owed);
      await assert.rejects(pay(name, 1), /saldo/iu, `${name}, once settled`);
    }
  });
});

void test("the last receipt of a book is the last one that still holds money", async () => {
  await booked(async (scene) => {
    const { tx, service, contractId } = scene;
    const code = randomUUID();
    const { tracks } = await tx.productLine.create({
      data: {
        key: code,
        name: code,
        tracks: {
          create: {
            name: code,
            stages: { create: { name: code, internalCode: code, sequence: 1 } },
          },
        },
      },
      include: { tracks: { include: { stages: true } } },
    });
    const stageId = tracks[0]!.stages[0]!.id;
    const order = await tx.order.create({
      data: {
        contractId,
        kind: "MATERIAL",
        principalAmountCents: PRICE,
        startDate: new Date("2025-12-15"),
        installmentCount: 1,
        dueDay: 15,
        installments: {
          create: { sequenceNumber: 1, dueDate: new Date("2025-12-15"), amountCents: PRICE },
        },
        material: {
          create: {
            stageId,
            name: "Livro",
            stageCode: "L1",
            category: "ADULT",
            payment: "INSTALLMENTS",
            listPriceCents: PRICE,
            cashDiscountPct: 0,
            quotedInstallments: 1,
            quotedInstallmentCents: PRICE,
            items: { create: { position: 1, stageId, name: "Livro", stageCode: "L1" } },
          },
        },
      },
      include: { installments: true },
    });
    const installmentId = order.installments[0]!.id;
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const told = async (): Promise<[number, { date: string; method: string } | null][]> => {
      const { acquisitions } = await service.studentMaterials({ studentId, now: NOW });
      return acquisitions.map(({ balanceCents, lastReceipt }) => [balanceCents, lastReceipt]);
    };
    const first = await receive(scene, { installmentId, on: "2025-12-20", method: "PIX" });
    const last = await receive(scene, { installmentId, on: "2026-01-05", method: "CASH" });
    const lastTold = { date: "2026-01-05", method: "Dinheiro" };
    assert.deepEqual(await told(), [[2_000, lastTold]]);
    await reverse(scene, { receipt: last, kind: "CANCELLATION", cents: 3_999 });
    assert.deepEqual(await told(), [[5_999, lastTold]]);
    await reverse(scene, { receipt: last, kind: "CANCELLATION", cents: 1 });
    assert.deepEqual(await told(), [[6_000, { date: "2025-12-20", method: "Pix" }]]);
    await reverse(scene, { receipt: first, kind: "REFUND", cents: 4_000, on: "2026-02-15" });
    assert.deepEqual(await told(), [[PRICE, null]]);
  });
});
