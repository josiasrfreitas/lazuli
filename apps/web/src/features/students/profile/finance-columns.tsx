import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { BookOpen, GraduationCap } from "lucide-react";
import type { ReactElement } from "react";
import { Badge, type DataTableColumn } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { installmentVm, businessDate, chargeLabel } from "~/features/installments/view-model";
import {
  installmentColumnMode,
  type InstallmentSituation,
} from "~/features/installments/column-policy";

export type FinanceRow = FinanceInstallmentRow & { id: string };

/** What a charge is, when it is due and how much; its actions belong to each screen. */
export function chargeFactColumns(
  situations: readonly InstallmentSituation[],
  /** Only on a list that spans contracts: the term of the one a charge belongs to. */
  terms?: ReadonlyMap<string, string>,
): DataTableColumn<FinanceRow>[] {
  const mode = installmentColumnMode(situations);
  const overdue = mode === "unpaid" && situations[0] === "OVERDUE";
  return [
    {
      id: "kind",
      header: copyPt.type,
      width: terms ? "medium" : "standard",
      cell: (row) => <ChargeKind row={row} term={terms?.get(row.orderId)} />,
    },
    {
      id: "due",
      header: overdue ? copyPt.timeInDelay : copyPt.dueDate,
      width: "medium",
      cell: (row) => <DueDate row={row} overdue={overdue} />,
    },
    {
      id: "amount",
      header: copyPt.nominalValue,
      width: "standard",
      numeric: true,
      cell: (row) => <InstallmentAmounts row={row} />,
    },
    ...conditionalFinanceColumns(mode),
  ];
}

function conditionalFinanceColumns(
  mode: ReturnType<typeof installmentColumnMode>,
): DataTableColumn<FinanceRow>[] {
  const columns: DataTableColumn<FinanceRow>[] = [];
  if (mode === "standard" || mode === "paid")
    columns.push({
      id: "paid",
      header: copyPt.valuePaid,
      width: "standard",
      numeric: true,
      cell: (row) => money(row.paidAmountCents),
    });
  if (mode === "paid")
    columns.push(
      {
        id: "paidOn",
        header: copyPt.dateOfPayment,
        width: "medium",
        cell: (row) => formatDateOnlyBR(row.paidOn ?? undefined),
      },
      {
        id: "paymentMethods",
        header: copyPt.paymentMethod,
        width: "medium",
        cell: (row) => row.paymentMethodNames?.join(", ") || "—",
      },
    );
  if (mode === "standard")
    columns.push({
      id: "status",
      header: copyPt.status,
      width: "standard",
      cell: (row) => <InstallmentStatus row={row} />,
    });
  return columns;
}

function ChargeKind({
  row,
  term,
}: {
  row: FinanceInstallmentRow;
  term: string | undefined;
}): ReactElement {
  const Icon = row.origin === "MATERIAL" ? BookOpen : GraduationCap;
  return (
    <div className="grid gap-1">
      <span className="flex items-center gap-2 font-medium">
        <Icon className="size-4 shrink-0 text-icon" aria-hidden="true" />
        <span className="min-w-0 break-words">{chargeLabel(row)}</span>
      </span>
      <span className="text-caption text-muted-foreground">{chargeKindDetail(row)}</span>
      {term && <span className="text-caption text-muted-foreground">{term}</span>}
    </div>
  );
}

function chargeKindDetail(row: FinanceInstallmentRow): string {
  if (row.origin === "MATERIAL") return row.material?.name ?? copyPt.materials;
  return row.origin === "TUITION" || row.scheduleTotal > 1
    ? formatMessage(copyPt.formatInstallmentOf, row.sequenceNumber, row.scheduleTotal)
    : copyPt.singleCollection;
}

function DueDate({ row, overdue }: { row: FinanceInstallmentRow; overdue: boolean }): ReactElement {
  return overdue ? (
    <div className="grid gap-1">
      <span className="font-medium text-destructive">
        {row.overdueDays} {copyPt.daysInDelay}
      </span>
      <span className="text-caption text-muted-foreground">
        {copyPt.youOverdueIn} {formatDateOnlyBR(row.dueDate)}
      </span>
    </div>
  ) : (
    <span className="font-numeric whitespace-nowrap tabular-nums">
      {formatDateOnlyBR(row.dueDate)}
    </span>
  );
}

function InstallmentAmounts({ row }: { row: FinanceInstallmentRow }): ReactElement {
  return (
    <div className="grid gap-1">
      <span>{money(row.originalAmountCents)}</span>
      {row.collectibleBalanceCents > 0 && (
        <span className="text-caption text-muted-foreground">
          {copyPt.balance} {money(row.collectibleBalanceCents)}
        </span>
      )}
    </div>
  );
}

function InstallmentStatus({ row }: { row: FinanceInstallmentRow }): ReactElement {
  const badge = installmentVm(row, businessDate(new Date())).badge;
  return <Badge variant={badge.variant}>{badge.label}</Badge>;
}
