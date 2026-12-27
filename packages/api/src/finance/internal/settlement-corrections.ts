import { settlementCorrections } from "@lazuli/domain";
import { badRequest } from "../../trpc/errors.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import {
  adjustmentDate,
  CORRECTION_REASONS,
  isBackdatedCorrection,
  lastFactDate,
  settlementHistory,
} from "./settlement-history.js";
import { type FinanceDatabase, toDateOnly } from "./shared.js";

export type CorrectionRole = "BACKDATED_INTEREST" | "BACKDATED_FORGIVENESS";
export type CorrectionEntry = {
  date: string;
  amountCents: number;
  role: CorrectionRole;
  paymentAllocationId: string | null;
  agreementId: string | null;
};

/**
 * Fits the entries recorded after a payment's real date to what that payment left open. Always
 * worked out from the whole history, so it can run again after an undo or a cancellation: earlier
 * corrections are replaced, never piled up, and every other entry stays as it was recorded.
 */
export async function reconcileLaterFacts(
  database: FinanceDatabase,
  input: { installmentIds: string[]; staffUserId: string },
): Promise<void> {
  await reconcileItems(await loadSettlementItems(database, input.installmentIds), {
    database,
    staffUserId: input.staffUserId,
  });
}

/**
 * After a cancellation. A due date moved later may leave interest already paid without support; it
 * is taken back only as far as something is owed, and never becomes credit that stops the rest.
 */
export async function reconcileCancellation(
  database: FinanceDatabase,
  input: { installmentIds: string[]; staffUserId: string },
): Promise<void> {
  await reconcileItems(await loadSettlementItems(database, input.installmentIds), {
    database,
    staffUserId: input.staffUserId,
    keepsPaidInterest: true,
  });
}

/** Nothing to fit when the payment is the last thing that happened to the installment. */
export async function reconcileAfterPayment(
  database: FinanceDatabase,
  input: { installmentIds: string[]; date: string; staffUserId: string },
): Promise<void> {
  const items = await loadSettlementItems(database, input.installmentIds);
  await reconcileItems(
    items.filter((item) => lastFactDate(settlementHistory(item)) > input.date),
    { database, staffUserId: input.staffUserId },
  );
}

async function reconcileItems(
  items: SettlementItem[],
  input: { database: FinanceDatabase; staffUserId: string; keepsPaidInterest?: true },
): Promise<void> {
  const { database } = input;
  for (const item of items) {
    const { entries: wanted, creditCents } = input.keepsPaidInterest
      ? cappedCorrections(item)
      : wantedCorrections(item);
    if (creditCents > 0)
      throw badRequest(
        `Parcela ${item.sequenceNumber}: os recebimentos que restam passariam do valor da parcela. Estorne primeiro o recebimento mais recente dela.`,
      );
    const current = item.adjustments.filter((row) => isBackdatedCorrection(row));
    if (
      sameEntries(
        current.map((row) => ({ ...row, date: adjustmentDate(row) })),
        wanted,
      )
    )
      continue;
    await database.installmentAdjustment.updateMany({
      where: { id: { in: current.map((row) => row.id) } },
      data: { deletedAt: new Date(), updatedById: input.staffUserId },
    });
    for (const entry of wanted)
      await database.installmentAdjustment.create({
        data: {
          installmentId: item.id,
          type: "CORRECTION",
          chargeOnly: true,
          amountCents: entry.amountCents,
          role: entry.role,
          paymentAllocationId: entry.paymentAllocationId,
          agreementId: entry.agreementId,
          reason: CORRECTION_REASONS[entry.role],
          effectiveDate: toDateOnly(entry.date),
          createdById: input.staffUserId,
          updatedById: input.staffUserId,
        },
      });
  }
}

type Wanted = { entries: CorrectionEntry[]; creditCents: number };

/** Interest already paid is not given back as credit: the latest corrections give way first. */
export function cappedCorrections(item: SettlementItem): Wanted {
  const { entries, creditCents } = wantedCorrections(item);
  let excess = creditCents;
  const capped = entries.toReversed().flatMap((row) => {
    if (row.role !== "BACKDATED_INTEREST" || row.amountCents >= 0) return [row];
    const kept = Math.min(excess, -row.amountCents);
    excess -= kept;
    return row.amountCents + kept === 0 ? [] : [{ ...row, amountCents: row.amountCents + kept }];
  });
  return { entries: capped.toReversed(), creditCents: excess };
}

/** Replays every dated fact against the terms, whatever was corrected before. */
export function wantedCorrections(item: SettlementItem): Wanted {
  const history = settlementHistory(
    item,
    item.adjustments.filter((row) => !isBackdatedCorrection(row)),
  );
  const { interest, waivers, balanceCents } = settlementCorrections(history, lastFactDate(history));
  const entries = [
    ...waivers.map(({ sourceId, ...row }) => ({
      ...row,
      role: "BACKDATED_FORGIVENESS" as const,
      paymentAllocationId: item.allocations.find((entry) => entry.id === sourceId)?.id ?? null,
      agreementId: item.agreements.find((entry) => entry.id === sourceId)?.id ?? null,
    })),
    ...interest.map((row) => ({
      ...row,
      role: "BACKDATED_INTEREST" as const,
      paymentAllocationId: null,
      agreementId: null,
    })),
  ];
  return { entries, creditCents: Math.max(0, -balanceCents) };
}

function sameEntries(
  current: (Omit<CorrectionEntry, "role"> & { role: string | null })[],
  wanted: CorrectionEntry[],
): boolean {
  const keys = (rows: typeof current): string =>
    rows
      .map(
        (row) =>
          `${row.date}|${row.amountCents}|${row.role}|${row.paymentAllocationId ?? row.agreementId}`,
      )
      .toSorted()
      .join("\n");
  return keys(current) === keys(wanted);
}
