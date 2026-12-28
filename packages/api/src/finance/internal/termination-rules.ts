import {
  terminationFeeCents,
  terminationFeePct,
  terminationSettlement,
  type TerminationSettlement,
} from "@lazuli/domain";
import type { ContractTerminationConfirm, ContractTerminationKind } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { TerminationPreview } from "./contract-termination.js";

const MAX_DATABASE_INTEGER_CENTS = 2_147_483_647;

export type TerminationTerms = {
  kind: ContractTerminationKind;
  effectiveDate: string;
  waivedInstallmentIds: string[];
  feePct: number;
  settlement: TerminationSettlement;
};

/**
 * Refuses only what cannot be recorded. Unusual choices, such as a payment after the end, a class
 * that goes on or charges above the calculated ones, are the staff's to make; the screen warns.
 */
export function validateTermination(
  values: ContractTerminationConfirm,
  preview: TerminationPreview,
): TerminationTerms {
  if (preview.version !== values.version)
    throw badRequest(
      "O contrato, as parcelas ou a matrícula mudaram. Atualize a prévia antes de confirmar.",
    );
  const { kind = "WITHDRAWAL", effectiveDate = preview.today, waivedInstallmentIds = [] } = values;
  assertEffectiveDate(effectiveDate, preview);
  const feeCents =
    values.feeCents ?? terminationFeeCents(preview.openPrincipalCents, values.feePct ?? 0);
  const settlement = terminationSettlement(preview.lines, {
    effectiveDate,
    waivedIds: waivedInstallmentIds,
    feeCents,
    retainedChargesCents: values.retainedChargesCents,
  });
  assertWaivedSelection(waivedInstallmentIds, settlement);
  assertSettlementTerms(values, { settlement, today: preview.today });
  assertEnrollmentSelection(values, preview);
  return {
    kind,
    effectiveDate,
    waivedInstallmentIds,
    feePct: terminationFeePct(preview.openPrincipalCents, feeCents),
    settlement,
  };
}

function assertWaivedSelection(ids: string[], { overdueIds }: TerminationSettlement): void {
  if (new Set(ids).size !== ids.length || ids.some((id) => !overdueIds.includes(id)))
    throw badRequest("Escolha apenas parcelas vencidas deste contrato para cancelar sem cobrar.");
}

function assertSettlementTerms(
  values: ContractTerminationConfirm,
  { settlement, today }: { settlement: TerminationSettlement; today: string },
): void {
  const { totalCents } = settlement;
  if (totalCents > 0 && values.dueDate < today)
    throw badRequest("O vencimento do acerto deve ser hoje ou uma data futura.");
  if (!Number.isSafeInteger(totalCents) || totalCents > MAX_DATABASE_INTEGER_CENTS)
    throw badRequest("O valor do acerto ultrapassa o limite permitido.");
}

function assertEffectiveDate(effectiveDate: string, preview: TerminationPreview): void {
  if (effectiveDate > preview.today)
    throw badRequest("A data de encerramento não pode ser futura.");
  if (effectiveDate < preview.earliestEffectiveDate)
    throw badRequest(
      `Escolha uma data a partir de ${brazilianDate(preview.earliestEffectiveDate)}: antes dela o contrato ainda não tinha começado.`,
    );
}

function brazilianDate(date: string): string {
  return date.split("-").toReversed().join("/");
}

function assertEnrollmentSelection(
  values: ContractTerminationConfirm,
  preview: TerminationPreview,
): void {
  if (
    new Set(values.enrollmentIds).size !== values.enrollmentIds.length ||
    values.enrollmentIds.some((id) => !preview.enrollments.some((row) => row.id === id))
  )
    throw badRequest("Selecione apenas matrículas ativas deste aluno.");
}
