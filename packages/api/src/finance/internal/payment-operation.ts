import type { PaymentEntry } from "@lazuli/db";
import { createHash } from "node:crypto";
import type { PaymentOperationInput } from "@lazuli/validators";
import { lockInstallments, persistPayment, type PaymentEntrySummary } from "./payment-store.js";
import { assertCardFee } from "./card-fee.js";
import {
  loadSettlementItems,
  settlementLine,
  type SettlementItem,
  type SettlementLine,
} from "./settlement-data.js";
import {
  isReceivablePayment,
  persistSettlementAdjustments,
  unreceivablePayment,
} from "./settlement-write.js";
import { chargeName, staleCharge } from "./stale-charge.js";
import { badRequest } from "../../trpc/errors.js";
import { sortStrings, toDateOnly, type FinanceDatabase } from "./shared.js";

type OperationContext = {
  database: FinanceDatabase;
  values: PaymentOperationInput;
  staffUserId: string;
  now: Date;
};

export async function confirmPayments(input: OperationContext): Promise<PaymentEntrySummary[]> {
  const { database, values } = input;
  const fingerprint = createHash("sha256").update(JSON.stringify(values)).digest("hex");
  // Serializes retries before checking their durable result, even when items no longer have balance.
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${values.operationId}, 0))`;
  const existing = await database.paymentEntry.findMany({
    where: { operationId: values.operationId },
  });
  if (existing.length > 0) {
    if (existing.some((entry) => entry.operationFingerprint !== fingerprint))
      throw badRequest("Operação já usada com outros dados.");
    return replayReceipts(values, existing);
  }
  const ids = values.receipts.flatMap((receipt) =>
    receipt.allocations.map((row) => row.installmentId),
  );
  if (new Set(ids).size !== ids.length)
    throw badRequest("Cada parcela deve aparecer uma única vez na operação.");
  await lockInstallments(database, sortStrings(ids));
  const lines = await validateOperation(input, ids);
  await persistSettlementAdjustments({ ...input, date: values.date, lines });
  return persistReceipts(input, fingerprint);
}

async function validateOperation(
  input: OperationContext,
  ids: string[],
): Promise<SettlementLine[]> {
  const items = await loadSettlementItems(input.database, ids);
  const credit = await isCredit(input);
  const lines: SettlementLine[] = [];
  for (const receipt of input.values.receipts) {
    const allocated = receipt.allocations.reduce((sum, row) => sum + row.amountCents, 0);
    if (allocated !== receipt.amountCents)
      throw badRequest("Total recebido deve coincidir com as alocações.");
    assertCardFee(receipt, { items, credit });
    for (const allocation of receipt.allocations) {
      const item = items.find((entry) => entry.id === allocation.installmentId);
      if (!item)
        throw badRequest(
          "Uma das cobranças não foi encontrada. Atualize a lista e escolha de novo.",
        );
      const line = await agreedLine(input, { item, allocation, payerId: receipt.payerId });
      lines.push(line);
    }
  }
  return lines;
}

type Allocation = PaymentOperationInput["receipts"][number]["allocations"][number];

/** The charge as it is now, refused when it is not what staff saw. */
async function agreedLine(
  { database, values, now }: OperationContext,
  { item, allocation, payerId }: { item: SettlementItem; allocation: Allocation; payerId: string },
): Promise<SettlementLine> {
  const line = settlementLine({
    item,
    date: values.date,
    amountCents: allocation.amountCents,
    charges: allocation.charges,
    now,
  });
  if (line.payerId !== payerId)
    throw badRequest(`${await chargeName(database, item)} pertence a outro pagador.`);
  if (line.version !== allocation.version) throw await staleCharge(database, item);
  if (!isReceivablePayment(line)) throw unreceivablePayment(await chargeName(database, item));
  return line;
}

async function isCredit({ database, values }: OperationContext): Promise<boolean> {
  const method = await database.paymentMethod.findUnique({
    where: { code: values.method },
    select: { allowsExternalInstallments: true },
  });
  return method?.allowsExternalInstallments ?? false;
}

async function persistReceipts(
  input: OperationContext,
  fingerprint: string,
): Promise<PaymentEntrySummary[]> {
  const results: PaymentEntrySummary[] = [];
  for (const receipt of input.values.receipts) {
    const stored = await persistPayment({
      ...input,
      values: {
        ...receipt,
        date: toDateOnly(input.values.date),
        method: input.values.method,
        commandFingerprint: fingerprint,
      },
      allocationRows: receipt.allocations,
    });
    await input.database.paymentEntry.update({
      where: { id: stored.paymentEntry.id },
      data: {
        operationId: input.values.operationId,
        operationFingerprint: fingerprint,
      },
    });
    results.push(stored.paymentEntry);
  }
  return results;
}

function replayReceipts(
  values: PaymentOperationInput,
  stored: PaymentEntry[],
): PaymentEntrySummary[] {
  return values.receipts.map((receipt) => {
    const row = stored.find((entry) => entry.commandId === receipt.commandId);
    if (!row) throw badRequest("Operação incompleta; confira os recebimentos registrados.");
    return {
      id: row.id,
      payerId: row.payerId,
      date: row.date,
      amountCents: row.amountCents,
      method: row.method,
      externalInstallments: row.externalInstallments,
      note: row.note,
      externalReference: row.externalReference,
    };
  });
}
