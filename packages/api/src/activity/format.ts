import type {
  ContractTerminationConfirm,
  ManualCharges,
  PaymentOperationInput,
} from "@lazuli/validators";
import { STUDENT_STATUS_LABELS } from "@lazuli/validators";
const CENTS_PER_UNIT = 100;
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export function activityMoney(cents: number): string {
  return money.format(cents / CENTS_PER_UNIT);
}

/** What a payment taken back after the end of the contract left owed, or did not. */
export function endedContractReversalText(
  outcome: { chargedAgainCents: number; releasedCents: number } | null,
): string {
  const { chargedAgainCents = 0, releasedCents = 0 } = outcome ?? {};
  return [
    chargedAgainCents > 0 &&
      ` O contrato já terminou: ${activityMoney(chargedAgainCents)} voltam a ser cobrados.`,
    releasedCents > 0 &&
      ` O contrato já terminou: ${activityMoney(releasedCents)} não voltam a ser cobrados.`,
  ]
    .filter((text) => typeof text === "string")
    .join("");
}

/** Fine and interest typed at the counter, so the activity says what was charged beyond the bill. */
export function manualChargesDescription(input: PaymentOperationInput): string {
  const charges = input.receipts.flatMap((receipt) =>
    receipt.allocations.flatMap((row) => (row.charges ? [row.charges] : [])),
  );
  const lateFee = charges.reduce((sum, row) => sum + (row.lateFeeCents ?? 0), 0);
  const interest = charges.reduce((sum, row) => sum + (row.interestCents ?? 0), 0);
  const waivedInterest = charges.some((row) => (row.interestCents ?? row.interestPct) === 0);
  const ratesOnly = charges.flatMap((row) =>
    row.interestCents === undefined && row.interestPct ? [`${row.interestPct}%`] : [],
  );
  return [
    lateFee > 0 ? ` Multa: ${activityMoney(lateFee)}.` : "",
    interest > 0 ? ` Juros: ${activityMoney(interest)}.` : "",
    ratesOnly.length > 0 ? ` Juros: ${ratesOnly.join(", ")}.` : "",
    waivedInterest ? " Sem juros por escolha da equipe." : "",
    punctualityDescription(charges),
  ].join("");
}

function punctualityDescription(charges: ManualCharges[]): string {
  const granted = charges.filter((row) => row.grantPunctualityDiscount);
  const forgiven = charges.filter((row) => row.forgiveCharges).length;
  const discount = granted.length > 0 ? " Desconto de pontualidade concedido fora do prazo." : "";
  if (forgiven === 0) return granted.length > 0 ? `${discount} Encargos mantidos.` : "";
  if (forgiven === charges.length) return `${discount} Encargos perdoados.`;
  return `${discount} Encargos perdoados em ${forgiven} de ${charges.length} parcelas.`;
}

export function terminationDescription(
  input: ContractTerminationConfirm,
  outcome: {
    effectiveDate: string;
    waivedOverdueCents: number;
    totalCents: number;
    feeCents: number;
    studentStatus: "DROPPED" | "SUSPENDED" | null;
  },
): string {
  return [
    `Encerrado em ${outcome.effectiveDate.split("-").toReversed().join("/")}.`,
    `Parcelas vencidas canceladas sem cobrança: ${activityMoney(outcome.waivedOverdueCents)}.`,
    `Multa negociada: ${activityMoney(outcome.feeCents)}.`,
    `Encargos mantidos: ${activityMoney(input.retainedChargesCents)}.`,
    `Total do acerto: ${activityMoney(outcome.totalCents)}.`,
    `${input.enrollmentIds.length} matrícula(s) encerrada(s).`,
    ...(outcome.studentStatus
      ? [`Situação do aluno: ${STUDENT_STATUS_LABELS[outcome.studentStatus]}.`]
      : []),
    input.reason,
  ].join(" ");
}

export function terminationUndoDescription(
  review: {
    effectiveDate: string;
    reopened: { count: number; cents: number };
    settlementCents: number;
    classes: string[];
    studentStatus: keyof typeof STUDENT_STATUS_LABELS | null;
  },
  reason: string | undefined,
): string {
  return [
    `O encerramento de ${review.effectiveDate.split("-").toReversed().join("/")} foi desfeito.`,
    `${review.reopened.count} parcela(s) voltaram a ser cobradas: ${activityMoney(review.reopened.cents)}.`,
    ...(review.settlementCents > 0
      ? [`Acerto cancelado: ${activityMoney(review.settlementCents)}.`]
      : []),
    ...(review.classes.length > 0 ? [`Matrícula retomada: ${review.classes.join(", ")}.`] : []),
    ...(review.studentStatus
      ? [`Situação do aluno: ${STUDENT_STATUS_LABELS[review.studentStatus]}.`]
      : []),
    ...(reason ? [reason] : []),
  ].join(" ");
}
