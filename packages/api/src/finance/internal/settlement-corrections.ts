import { settlementCorrections } from "@lazuli/domain";
import { badRequest } from "../../trpc/errors.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import {
  adjustmentDate,
  CORRECTION_REASONS,
  isBackdatedCorrection,
  lastFactDate,
  settlementHistory,
  settlementOn,
} from "./settlement-history.js";
import { type FinanceDatabase, toDateOnly } from "./shared.js";

type Entry = { date: string; amountCents: number; reason: string };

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
  input: { database: FinanceDatabase; staffUserId: string },
): Promise<void> {
  const { database } = input;
  for (const item of items) {
    const wanted = wantedCorrections(item);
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
          reason: entry.reason,
          effectiveDate: toDateOnly(entry.date),
          createdById: input.staffUserId,
          updatedById: input.staffUserId,
        },
      });
  }
}

/** After a cancellation, only installments that already carry corrections need them again. */
export async function refreshCorrections(
  database: FinanceDatabase,
  input: { installmentIds: string[]; staffUserId: string },
): Promise<void> {
  const rows = await database.installmentAdjustment.findMany({
    where: {
      installmentId: { in: input.installmentIds },
      deletedAt: null,
      type: "CORRECTION",
      chargeOnly: true,
      reason: { in: Object.values(CORRECTION_REASONS) },
    },
    select: { installmentId: true },
  });
  const installmentIds = [...new Set(rows.map((row) => row.installmentId))];
  if (installmentIds.length > 0) await reconcileLaterFacts(database, { ...input, installmentIds });
}

function wantedCorrections(item: SettlementItem): Entry[] {
  const history = settlementHistory(
    item,
    item.adjustments.filter((row) => !isBackdatedCorrection(row)),
  );
  const through = lastFactDate(history);
  const { interestCents, reductions, balanceCents } = settlementCorrections(
    settlementOn(history, through),
  );
  if (balanceCents < 0)
    throw badRequest(
      `Parcela ${item.sequenceNumber}: os recebimentos que restam passariam do valor da parcela. Estorne primeiro o recebimento mais recente dela.`,
    );
  return [
    ...reductions.map((row) => ({ ...row, reason: CORRECTION_REASONS.forgiveness })),
    ...(interestCents === 0
      ? []
      : [{ date: through, amountCents: interestCents, reason: CORRECTION_REASONS.interest }]),
  ];
}

function sameEntries(
  current: { date: string; amountCents: number; reason: string | null }[],
  wanted: Entry[],
): boolean {
  const keys = (rows: typeof current): string =>
    rows
      .map((row) => `${row.date}|${row.amountCents}|${row.reason}`)
      .toSorted()
      .join("\n");
  return keys(current) === keys(wanted);
}
