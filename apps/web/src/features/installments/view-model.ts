import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { BadgeVariant } from "@lazuli/ui";
import type { FinanceInstallmentRow, FinanceOverduePayerGroup } from "@lazuli/validators";

import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
export { saoPauloDateOnly as businessDate } from "@lazuli/domain";
type InstallmentVm = {
  sequence: string;
  origin: string;
  dueDate: string;
  badge: { label: string; variant: BadgeVariant; description?: string };
};

export type InstallmentAmountVm = {
  nominal: string;
  paid: string;
  discount: string | null;
};

const PERCENTAGE_SCALE = 100;
const percentageFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

function discountPercentage(nominal: number, discounted: number): string {
  return percentageFormatter.format(((nominal - discounted) / nominal) * PERCENTAGE_SCALE);
}

export function installmentAmountVm(row: FinanceInstallmentRow): InstallmentAmountVm {
  return {
    nominal: formatBRLFromCents(row.originalAmountCents),
    paid: row.paidAmountCents > 0 ? formatBRLFromCents(row.paidAmountCents) : "—",
    discount:
      row.paidAmountCents > 0 && row.expectedAmountCents < row.originalAmountCents
        ? formatMessage(
            copyPt.formatDiscountApplied,
            discountPercentage(row.originalAmountCents, row.expectedAmountCents),
          )
        : null,
  };
}

type OverduePayerSummaryVm = {
  description: string;
  balance: string;
};

function countLabel(count: number, labels: readonly [singular: string, plural: string]): string {
  return `${count} ${count === 1 ? labels[0] : labels[1]}`;
}

export function overduePayerSummaryVm(group: FinanceOverduePayerGroup): OverduePayerSummaryVm {
  return {
    description: [
      countLabel(group.installmentCount, [copyPt.installmentOverdue, copyPt.overdueInstallments]),
      countLabel(group.beneficiaries.length, ["aluno", "alunos"]),
      formatMessage(copyPt.formatOldestAgo, countLabel(group.maxOverdueDays, ["dia", "dias"])),
    ].join(" · "),
    balance: formatBRLFromCents(group.collectibleBalanceCents),
  };
}
export function installmentVm(row: FinanceInstallmentRow, today: string): InstallmentVm {
  return {
    sequence: formatMessage(copyPt.formatOf3, row.sequenceNumber, row.scheduleTotal),
    origin: chargeLabel(row),
    dueDate: formatDateOnlyBR(row.dueDate),
    badge: installmentStatusBadge(row, today),
  };
}

/** The same words the student page uses for each kind. */
export function originLabel(origin: FinanceInstallmentRow["origin"]): string {
  return {
    TUITION: copyPt.ledgerTuition,
    ENROLLMENT_FEE: copyPt.ledgerEnrollmentFee,
    MATERIAL: copyPt.ledgerBook,
    OTHER: copyPt.ledgerLoose,
  }[origin];
}

/**
 * The name of a charge: the settlement of an ended contract is named as such; otherwise what staff
 * wrote says more than its kind, and replaces "Avulsa".
 */
export function chargeLabel(
  row: Pick<FinanceInstallmentRow, "origin" | "description"> &
    Partial<Pick<FinanceInstallmentRow, "terminationRole">>,
): string {
  if (row.terminationRole === "SETTLEMENT") return copyPt.terminationSettlement;
  if (!row.description) return originLabel(row.origin);
  return row.origin === "OTHER"
    ? row.description
    : `${originLabel(row.origin)} · ${row.description}`;
}
type InstallmentStatusRow = Pick<
  FinanceInstallmentRow,
  | "status"
  | "dueDate"
  | "paidAmountCents"
  | "overdueDays"
  | "collectibleBalanceCents"
  | "suspendedUntil"
  | "terminationRole"
>;

export function installmentStatusBadge(
  row: InstallmentStatusRow,
  today: string,
): InstallmentVm["badge"] {
  const suspension = suspensionBadge(row, today);
  if (suspension) return suspension;
  switch (row.status) {
    case "PAID": {
      return { label: copyPt.paidFeminine, variant: "success" };
    }
    case "WAIVED": {
      if (row.terminationRole === "REPLACED")
        return {
          label: copyPt.terminationReplaced,
          variant: "neutral",
          description: copyPt.terminationReplacedHint,
        };
      return { label: copyPt.waivedFeminine, variant: "neutral" };
    }
    case "OVERDUE": {
      const overdue = formatMessage(
        copyPt.formatOverdueBy,
        row.overdueDays,
        row.overdueDays === 1 ? "dia" : "dias",
      );
      return row.paidAmountCents > 0
        ? { label: copyPt.partiallyPaidOverdue, variant: "destructive", description: overdue }
        : {
            label: formatMessage(copyPt.formatOverdueD, row.overdueDays),
            variant: "destructive",
            description: overdue,
          };
    }
    default: {
      if (row.paidAmountCents > 0) return { label: copyPt.partial, variant: "warning" };
      return row.dueDate === today
        ? { label: copyPt.dueToday, variant: "warning" }
        : { label: copyPt.upcoming, variant: "neutral" };
    }
  }
}

function suspensionBadge(
  row: InstallmentStatusRow,
  today: string,
): InstallmentVm["badge"] | undefined {
  if (row.collectibleBalanceCents > 0 && row.suspendedUntil && row.suspendedUntil >= today)
    return {
      label: copyPt.suspended,
      variant: "info",
      description: formatMessage(
        copyPt.formatNewDueDateNoNewInterestDuringSuspension,
        formatDateOnlyBR(row.suspendedUntil),
      ),
    };
  return undefined;
}
