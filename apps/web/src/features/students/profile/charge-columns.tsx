"use client";
import type { ReactElement } from "react";
import { DollarSign, Handshake, Paperclip, ReceiptText } from "lucide-react";
import { isNegotiableInstallment } from "@lazuli/domain";
import { Button, Tooltip, TooltipContent, TooltipTrigger, type DataTableColumn } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import type { InstallmentSituation } from "~/features/installments/column-policy";
import { originLabel } from "~/features/installments/view-model";
import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { chargeFactColumns, type FinanceRow } from "./finance-columns";
import styles from "./student-charges.module.css";

export type ChargeHandlers = {
  /** The oldest charge still owed: the one action of the screen that stands out. */
  priorityId: string | undefined;
  onReceive: (row: FinanceInstallmentRow) => void;
  onNegotiate: (row: FinanceInstallmentRow) => void;
  onReceipt: (row: FinanceInstallmentRow, options?: { attach: boolean }) => void;
  contractTerms?: ReadonlyMap<string, string> | undefined;
};

/** "Connect 3, parcela 2 de 3, vencimento 10/01/2027": names the charge in every action label. */
function chargeSubject(row: FinanceInstallmentRow): string {
  return formatMessage(
    copyPt.formatInstallmentOfDue2,
    row.material?.name ?? originLabel(row.origin),
    row.sequenceNumber,
    row.scheduleTotal,
    formatDateOnlyBR(row.dueDate),
  );
}

/** Inside a book the first column counts its installments; the book itself is already named. */
export function chargeColumns(
  handlers: ChargeHandlers,
  { situations, book = false }: { situations: InstallmentSituation[]; book?: boolean },
): DataTableColumn<FinanceRow>[] {
  return [
    ...chargeFactColumns(situations, handlers.contractTerms).map((column) =>
      book && column.id === "kind"
        ? { ...column, header: copyPt.installment, cell: installmentCell }
        : column,
    ),
    {
      id: "action",
      header: <span className="sr-only">{copyPt.actions}</span>,
      width: "wide",
      cell: (row) => <ChargeAction row={row} handlers={handlers} />,
    },
  ];
}

function installmentCell({ sequenceNumber, scheduleTotal }: FinanceRow): ReactElement {
  return (
    <span className="font-medium">
      {scheduleTotal === 1
        ? copyPt.upfront
        : formatMessage(copyPt.formatOf3, sequenceNumber, scheduleTotal)}
    </span>
  );
}

function ChargeAction({
  row,
  handlers,
}: {
  row: FinanceRow;
  handlers: ChargeHandlers;
}): ReactElement | null {
  if (row.status === "PAID") return <ProofAction row={row} onReceipt={handlers.onReceipt} />;
  if (row.collectibleBalanceCents <= 0) return null;
  return (
    <div className={styles.rowActions}>
      {isNegotiableInstallment(row) && (
        <Button
          size="sm"
          variant="ghost"
          aria-label={formatMessage(copyPt.formatNegotiate, chargeSubject(row))}
          onClick={() => handlers.onNegotiate(row)}
        >
          <Handshake aria-hidden="true" /> {copyPt.negotiate}
        </Button>
      )}
      <Button
        size="sm"
        variant={row.installmentId === handlers.priorityId ? "primary" : "secondary"}
        aria-label={formatMessage(copyPt.formatReceive, chargeSubject(row))}
        onClick={() => handlers.onReceive(row)}
      >
        <DollarSign aria-hidden="true" /> {copyPt.receive}
      </Button>
    </div>
  );
}

function ProofAction({
  row,
  onReceipt,
}: {
  row: FinanceRow;
  onReceipt: ChargeHandlers["onReceipt"];
}): ReactElement {
  if (row.hasProof)
    return (
      <div className={styles.rowActions}>
        <Button
          size="sm"
          variant="ghost"
          aria-label={formatMessage(copyPt.formatViewProofOfPayment, chargeSubject(row))}
          onClick={() => onReceipt(row)}
        >
          <ReceiptText aria-hidden="true" /> {copyPt.seeProof}
        </Button>
      </div>
    );
  return (
    <div className={styles.rowActions}>
      <Button
        size="sm"
        variant="text"
        aria-label={formatMessage(copyPt.formatReceiptDetails, chargeSubject(row))}
        onClick={() => onReceipt(row)}
      >
        {copyPt.details}
      </Button>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={formatMessage(copyPt.formatPayAttachProofOf, chargeSubject(row))}
              onClick={() => onReceipt(row, { attach: true })}
            />
          }
        >
          <Paperclip aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>{copyPt.attachProof}</TooltipContent>
      </Tooltip>
    </div>
  );
}
