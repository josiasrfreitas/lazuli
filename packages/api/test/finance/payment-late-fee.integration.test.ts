import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { contractPayerFixture } from "../support/contract-payers.js";
import { ADMIN, caller, ensureAdminUser } from "../support/finance-test-support.js";
import {
  cleanPaymentOperations,
  confirmPaymentCommand,
  PAYMENT_NOW,
  paymentCommand,
} from "../support/payment-operation.js";

const PREFIX = "Late fee integration ";
const TWO_DAYS_LATE = "2026-02-02";
const FINE = 500;

void before(ensureAdminUser);
void after(async () => {
  const contract = { payer: { name: { startsWith: PREFIX } } };
  const paymentEntry = { payer: contract.payer };
  await db.paymentReversalAllocation.deleteMany({ where: { reversal: { paymentEntry } } });
  await db.paymentReversal.deleteMany({ where: { paymentEntry } });
  await db.contractRestructure.deleteMany({ where: { contract } });
  await cleanPaymentOperations(PREFIX);
});

/** Two installments of R$ 250,00 with 0,5% of interest a month and no fine. */
async function twoInstallments(): Promise<{
  contractId: string;
  payerId: string;
  first: string;
  second: string;
}> {
  const values = await contractPayerFixture(PREFIX);
  const contract = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({
      ...values,
      durationMonths: 2,
      installmentCount: 2,
      firstDueDate: "2026-01-31",
    }),
  );
  await db.contract.update({
    where: { id: contract.id },
    data: { interestRatePctMonthly: 0.5, fixedLateFeeCents: 0 },
  });
  const [first, second] = await db.installment.findMany({
    where: { order: { contractId: contract.id, kind: "TUITION" } },
    orderBy: { sequenceNumber: "asc" },
  });
  return {
    contractId: contract.id,
    payerId: contract.payer.id,
    first: first!.id,
    second: second!.id,
  };
}

type Preview = Awaited<ReturnType<ReturnType<typeof finance>["previewPayments"]>>[number];
type Suggestion = { cents: number; after: string } | undefined;
async function suggestedFine(installmentId: string, date: string): Promise<Suggestion> {
  const row = await quoted(installmentId, date);
  return row.suggestedLateFee;
}

async function quoted(installmentId: string, date: string): Promise<Preview> {
  const [row] = await finance(db, ADMIN.id).previewPayments(
    { date, items: [{ installmentId }] },
    PAYMENT_NOW,
  );
  assert.ok(row?.line, row?.error ?? "Missing quote");
  return row;
}

/** Includes the overdue ones, which keep their own terms unless someone asks for it. */
async function saveFine(contractId: string): Promise<void> {
  const operations = [
    { type: "SET_TERMS" as const, scope: "ALL" as const, terms: { fixedLateFeeCents: FINE } },
  ];
  const { version } = await caller().finance.previewContractRestructure({ contractId, operations });
  await caller().finance.confirmContractRestructure({
    contractId,
    operations,
    version,
    commandId: randomUUID(),
    reason: "Definido ao registrar um pagamento",
  });
}

void it("suggests the fine saved in the contract once for each installment, without owing it", async () => {
  const { contractId, payerId, first, second } = await twoInstallments();
  assert.equal(await suggestedFine(first, TWO_DAYS_LATE), undefined);
  await saveFine(contractId);

  const late = await quoted(first, TWO_DAYS_LATE);
  assert.deepEqual(late.suggestedLateFee, { cents: FINE, after: "2026-01-31" });
  assert.equal(late.line?.quote.settlementCents, 25_008);
  const charges = { lateFeeCents: FINE };
  const command = await paymentCommand({
    installmentId: first,
    payerId,
    date: TWO_DAYS_LATE,
    charges,
  });
  assert.equal(command.receipts[0]?.amountCents, 25_508);
  await confirmPaymentCommand(command);
  assert.equal(await suggestedFine(first, TWO_DAYS_LATE), undefined);

  const next = { installmentId: second, payerId, date: "2026-03-02" };
  assert.deepEqual(await suggestedFine(second, next.date), { cents: FINE, after: "2026-02-28" });
  const [part] = await confirmPaymentCommand(
    await paymentCommand({ ...next, amountCents: 10_000, charges }),
  );
  assert.equal(await suggestedFine(second, next.date), undefined);

  const allocation = await db.paymentAllocation.findFirstOrThrow({
    where: { paymentEntryId: part!.id },
  });
  await caller().finance.reversePayment({
    commandId: randomUUID(),
    paymentEntryId: part!.id,
    kind: "CANCELLATION",
    reason: "Lançado por engano",
    seenAvailableCents: 10_000,
    allocations: [{ paymentAllocationId: allocation.id, amountCents: 10_000 }],
  });
  assert.deepEqual(await suggestedFine(second, next.date), { cents: FINE, after: "2026-02-28" });
});
