"use client";
import type { ReactElement } from "react";
import {
  BookOpen,
  DollarSign,
  GraduationCap,
  Handshake,
  Paperclip,
  Pencil,
  Receipt,
  ReceiptText,
  Tag,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { isNegotiableInstallment } from "@lazuli/domain";
import { Badge, Button, IconAction, type DataTableColumn } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { businessDate, chargeLabel, installmentVm } from "~/features/installments/view-model";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { chargeEdit, chargeRemoval, type ChargeEdit, type ChargeRemoval } from "./charge-rules";
import styles from "./student-charges.module.css";

export type FinanceRow = FinanceInstallmentRow & { id: string };

export type ChargeHandlers = {
  /** The oldest charge still owed: the one action of the screen that stands out. */
  priorityId: string | undefined;
  /** The contract behind each order; charges posted on their own have none. */
  contractOf: (row: FinanceInstallmentRow) => string | undefined;
  /** Only while the list spans contracts: two of them can each have their "parcela 4 de 12". */
  termOf: (row: FinanceInstallmentRow) => string | undefined;
  bookInUse: (row: FinanceInstallmentRow) => boolean;
  onReceive: (row: FinanceInstallmentRow) => void;
  onNegotiate: (row: FinanceInstallmentRow) => void;
  onReceipt: (row: FinanceInstallmentRow, options?: { attach: boolean }) => void;
  onEdit: (row: FinanceInstallmentRow, edit: ChargeEdit) => void;
  onRemove: (row: FinanceInstallmentRow, removal: ChargeRemoval) => void;
};

export function chargeName(row: FinanceInstallmentRow): string {
  return row.material?.name ?? chargeLabel(row);
}

/** "Connect 3, parcela 2 de 3, vencimento 10/01/2027": names the charge in every action label. */
export function chargeSubject(row: FinanceInstallmentRow): string {
  return formatMessage(
    copyPt.formatInstallmentOfDue2,
    chargeName(row),
    row.sequenceNumber,
    row.scheduleTotal,
    formatDateOnlyBR(row.dueDate),
  );
}

/** The same columns under every filter; five of them fit beside the student's rail. */
export function chargeColumns(handlers: ChargeHandlers): DataTableColumn<FinanceRow>[] {
  return [
    {
      id: "kind",
      header: copyPt.type,
      width: "standard",
      cell: (row) => <ChargeKind {...{ row, handlers }} />,
    },
    {
      id: "due",
      header: copyPt.dueDate,
      width: "narrow",
      cell: (row) => (
        <span className="font-numeric whitespace-nowrap tabular-nums">
          {formatDateOnlyBR(row.dueDate)}
        </span>
      ),
    },
    {
      id: "amount",
      header: copyPt.amount,
      width: "narrow",
      numeric: true,
      cell: (row) => <ChargeAmount row={row} />,
    },
    {
      id: "status",
      header: copyPt.status,
      width: "standard",
      cell: (row) => <ChargeStatus row={row} />,
    },
    {
      id: "action",
      header: <span className="sr-only">{copyPt.actions}</span>,
      width: "medium",
      cell: (row) => <ChargeActions {...{ row, handlers }} />,
    },
  ];
}

const ICONS: Record<FinanceInstallmentRow["origin"], LucideIcon> = {
  TUITION: GraduationCap,
  ENROLLMENT_FEE: Receipt,
  MATERIAL: BookOpen,
  OTHER: Tag,
};

function ChargeKind({
  row,
  handlers,
}: {
  row: FinanceRow;
  handlers: ChargeHandlers;
}): ReactElement {
  const Icon = ICONS[row.origin];
  const term = handlers.termOf(row);
  return (
    <div className="grid gap-1">
      <span className="flex items-center gap-2 font-medium">
        <Icon className="size-4 shrink-0 text-icon" aria-hidden="true" />
        <span className="min-w-0 break-words">{chargeName(row)}</span>
      </span>
      <span className="text-caption text-muted-foreground">
        {kindDetail(row, handlers.bookInUse(row))}
      </span>
      {term && <span className="text-caption text-muted-foreground">{term}</span>}
    </div>
  );
}

function kindDetail(row: FinanceInstallmentRow, inUse: boolean): string {
  const place =
    row.origin === "TUITION" || row.scheduleTotal > 1
      ? formatMessage(copyPt.formatInstallmentOf, row.sequenceNumber, row.scheduleTotal)
      : copyPt.singleCollection;
  return [
    row.origin === "MATERIAL" && row.material && copyPt.book,
    place,
    inUse && copyPt.bookInUse,
  ]
    .filter(Boolean)
    .join(" · ");
}

function ChargeAmount({ row }: { row: FinanceInstallmentRow }): ReactElement {
  const { collectibleBalanceCents, originalAmountCents, paidAmountCents } = row;
  return (
    <div className="grid gap-1">
      <span>{money(originalAmountCents)}</span>
      {collectibleBalanceCents > 0 && collectibleBalanceCents !== originalAmountCents && (
        <span className="text-caption text-muted-foreground">
          {copyPt.balance} {money(collectibleBalanceCents)}
        </span>
      )}
      {row.status === "PAID" && paidAmountCents !== originalAmountCents && (
        <span className="text-caption text-muted-foreground">
          {formatMessage(copyPt.formatRowPaid, money(paidAmountCents))}
        </span>
      )}
    </div>
  );
}

function ChargeStatus({ row }: { row: FinanceInstallmentRow }): ReactElement {
  const badge = installmentVm(row, businessDate(new Date())).badge;
  const paid =
    row.status === "PAID" &&
    [
      row.paidOn && formatMessage(copyPt.formatIn2, formatDateOnlyBR(row.paidOn)),
      row.paymentMethodNames?.join(", "),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <div className="grid justify-items-start gap-1">
      <Badge variant={badge.variant} title={badge.description}>
        {badge.label}
      </Badge>
      {paid && <span className="text-caption text-muted-foreground">{paid}</span>}
    </div>
  );
}

function ChargeActions({
  row,
  handlers,
}: {
  row: FinanceRow;
  handlers: ChargeHandlers;
}): ReactElement | null {
  if (row.status === "PAID") return <ProofActions row={row} onReceipt={handlers.onReceipt} />;
  if (row.collectibleBalanceCents <= 0) return null;
  const contractId = handlers.contractOf(row);
  const edit = chargeEdit(row, contractId);
  const removal = chargeRemoval(row, contractId);
  const subject = chargeSubject(row);
  return (
    <div className={styles.rowActions}>
      {isNegotiableInstallment(row) && (
        <IconAction
          icon={<Handshake aria-hidden="true" />}
          label={formatMessage(copyPt.formatNegotiate, subject)}
          hint={copyPt.negotiate}
          onClick={() => handlers.onNegotiate(row)}
        />
      )}
      {edit && (
        <IconAction
          icon={<Pencil aria-hidden="true" />}
          label={formatMessage(copyPt.formatEdit, subject)}
          hint={copyPt.edit}
          onClick={() => handlers.onEdit(row, edit)}
        />
      )}
      {removal && (
        <IconAction
          icon={<Trash2 aria-hidden="true" />}
          label={formatMessage(copyPt.formatDelete, subject)}
          hint={copyPt.delete}
          onClick={() => handlers.onRemove(row, removal)}
        />
      )}
      <Button
        size="sm"
        variant={row.installmentId === handlers.priorityId ? "primary" : "secondary"}
        aria-label={formatMessage(copyPt.formatReceive, subject)}
        onClick={() => handlers.onReceive(row)}
      >
        <DollarSign aria-hidden="true" /> {copyPt.receive}
      </Button>
    </div>
  );
}

function ProofActions({
  row,
  onReceipt,
}: {
  row: FinanceRow;
  onReceipt: ChargeHandlers["onReceipt"];
}): ReactElement {
  const subject = chargeSubject(row);
  if (row.hasProof)
    return (
      <div className={styles.rowActions}>
        <Button
          size="sm"
          variant="ghost"
          aria-label={formatMessage(copyPt.formatViewProofOfPayment, subject)}
          onClick={() => onReceipt(row)}
        >
          <ReceiptText aria-hidden="true" /> {copyPt.seeProof}
        </Button>
      </div>
    );
  return (
    <div className={styles.rowActions}>
      <IconAction
        icon={<Paperclip aria-hidden="true" />}
        label={formatMessage(copyPt.formatPayAttachProofOf, subject)}
        hint={copyPt.attachProof}
        onClick={() => onReceipt(row, { attach: true })}
      />
      <Button
        size="sm"
        variant="text"
        aria-label={formatMessage(copyPt.formatReceiptDetails, subject)}
        onClick={() => onReceipt(row)}
      >
        {copyPt.details}
      </Button>
    </div>
  );
}
