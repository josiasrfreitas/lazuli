import type { InstallmentAgreement, Order } from "@lazuli/db";
import type { FinancialTreatmentConfirm } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { chargeDescription } from "./charge-source.js";
import { lockInstallments } from "./payment-store.js";
import { CLEARED_LATE_FEE } from "./settlement-history.js";
import { previewTreatment, treatmentHash, type TreatmentLine } from "./treatment-preview.js";
import { treatmentScope } from "./treatment-data.js";
import { type FinanceDatabase, toDateOnly } from "./shared.js";

type ConfirmInput = {
  database: FinanceDatabase;
  values: FinancialTreatmentConfirm;
  actor: { id: string; name: string };
  now: Date;
};

export async function confirmTreatment(input: ConfirmInput): Promise<{ count: number }> {
  const { database, values, now } = input;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${values.commandId}, 0))`;
  await lockInstallments(
    database,
    values.rows.map((row) => row.installmentId),
  );
  const previous = await database.installmentAgreement.findMany({
    where: { commandId: values.commandId },
  });
  const fingerprint = treatmentHash(values);
  if (previous.length > 0) {
    if (previous.some((row) => row.commandFingerprint !== fingerprint))
      throw badRequest("Esta confirmação já foi usada para outra tratativa.");
    return { count: previous.length };
  }
  const { commandId: _commandId, reason: _reason, version, ...request } = values;
  const result = await previewTreatment(database, { values: request, now });
  if (result.version !== version)
    throw badRequest(
      "As parcelas mudaram durante a confirmação. Confira os valores e confirme de novo.",
    );
  const changed = result.lines.filter(
    (line) => line.reductionCents > 0 || line.newDueDate !== null,
  );
  for (const line of changed)
    await persistTreatmentLine(input, { line, today: result.date, fingerprint });
  return { count: changed.length };
}

type PersistInput = Omit<ConfirmInput, "values"> & {
  values: Pick<FinancialTreatmentConfirm, "commandId" | "reason">;
};
type PersistedLine = Pick<
  TreatmentLine,
  | "installmentId"
  | "previousDueDate"
  | "newDueDate"
  | "chargesCents"
  | "lateFeeCents"
  | "reductionCents"
  | "balanceCents"
  | "newInterestCents"
  | "lateFeeCents"
>;

/** Writes one negotiation: its record, its entries and the new date. */
export async function persistTreatmentLine(
  input: PersistInput,
  context: { line: PersistedLine; today: string; fingerprint: string },
): Promise<void> {
  const { database, values, actor } = input;
  const { line, today, fingerprint } = context;
  const agreement = await database.installmentAgreement.create({
    data: {
      commandId: values.commandId,
      commandFingerprint: fingerprint,
      installmentId: line.installmentId,
      effectiveDate: toDateOnly(today),
      previousDueDate: toDateOnly(line.previousDueDate),
      newDueDate: line.newDueDate ? toDateOnly(line.newDueDate) : null,
      previousChargesCents: line.chargesCents + line.lateFeeCents,
      reductionCents: line.reductionCents,
      previousBalanceCents: line.balanceCents + line.lateFeeCents,
      reason: values.reason,
      actorId: actor.id,
      actorName: actor.name,
    },
    select: { id: true },
  });
  await treatmentAdjustments(input, { line, today, agreementId: agreement.id });
  if (line.newDueDate)
    await database.installment.update({
      where: { id: line.installmentId },
      data: {
        dueDate: toDateOnly(line.newDueDate),
        suspendedUntil: toDateOnly(line.newDueDate),
        updatedById: actor.id,
        overdueD30EmailSentAt: null,
      },
    });
}

async function treatmentAdjustments(
  input: PersistInput,
  context: { line: PersistedLine; today: string; agreementId: string },
): Promise<void> {
  const { database, values, actor } = input;
  const { line, today, agreementId } = context;
  for (const adjustment of [
    {
      type: "INTEREST" as const,
      role: "AGREEMENT_INTEREST" as const,
      amountCents: line.newInterestCents,
      chargeOnly: false,
      reason: "Juros apurados na tratativa",
    },
    // The late fee is charged once: entered and taken back, no later receipt suggests it again.
    ...(["LATE_FEE", "CORRECTION"] as const).map((type) => ({
      type,
      role: "AGREEMENT_FORGIVENESS" as const,
      amountCents: type === "LATE_FEE" ? line.lateFeeCents : -line.lateFeeCents,
      chargeOnly: true,
      reason: CLEARED_LATE_FEE,
    })),
    {
      type: "CORRECTION" as const,
      role: "AGREEMENT_FORGIVENESS" as const,
      amountCents: line.lateFeeCents - line.reductionCents,
      chargeOnly: true,
      reason: values.reason,
    },
  ]) {
    if (adjustment.amountCents === 0) continue;
    await database.installmentAdjustment.create({
      data: {
        ...adjustment,
        agreementId,
        installmentId: line.installmentId,
        effectiveDate: toDateOnly(today),
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
  }
}

type TreatmentHistoryRow = InstallmentAgreement & {
  installment: { sequenceNumber: number; order: Pick<Order, "kind" | "description"> };
};

/** Every negotiation, undone ones included. */
export async function treatmentHistory(
  database: FinanceDatabase,
  studentId: string,
): Promise<TreatmentHistoryRow[]> {
  const rows = await database.installmentAgreement.findMany({
    where: { installment: treatmentScope(studentId) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    include: {
      installment: {
        select: { sequenceNumber: true, order: { select: { kind: true, description: true } } },
      },
    },
  });
  return rows.map((row) => ({
    ...row,
    installment: {
      ...row.installment,
      order: { ...row.installment.order, description: chargeDescription(row.installment.order) },
    },
  }));
}
