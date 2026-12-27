import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { Alert } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { formatMessage } from "../../../i18n/format-message";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { NarrativeField } from "~/features/shared/task-form";
import styles from "./contract-restructure.module.css";

type Preview = RouterOutputs["finance"]["previewContractRestructure"];
type OrderChange = Preview["orders"][number];
type Move = OrderChange["moved"][number];
type Warning = Preview["warnings"][number];

/** The tuition total this draft leaves, always beside the button that moves it forward. */
export function RestructureTotal({
  total,
}: {
  total: { beforeCents: number; afterCents: number } | null;
}): ReactElement {
  return (
    <p className={styles.total} role="status">
      {total ? (
        <>
          <span>{copyPt.restructureTotal}</span>
          <strong>
            {total.afterCents === total.beforeCents
              ? money(total.beforeCents)
              : `${money(total.beforeCents)} → ${money(total.afterCents)}`}
          </strong>
          <span>{totalDifference(total)}</span>
        </>
      ) : (
        <span>{copyPt.restructureTotalPending}</span>
      )}
    </p>
  );
}

function totalDifference(total: { beforeCents: number; afterCents: number }): string {
  const cents = total.afterCents - total.beforeCents;
  if (cents === 0) return copyPt.restructureTotalSame;
  const pattern = cents > 0 ? copyPt.formatRestructureTotalUp : copyPt.formatRestructureTotalDown;
  return formatMessage(pattern, money(Math.abs(cents)));
}

type TermWarning = Extract<Warning, { resultingEndsOn: string }>;
function termWarningText(warning: TermWarning): string {
  const lastDay = formatDateOnlyBR(warning.resultingEndsOn);
  if (warning.code === "RENEWAL_OVERLAP")
    return formatMessage(
      copyPt.formatRestructureWarnRenewal,
      formatDateOnlyBR(warning.renewalStartsOn),
      lastDay,
    );
  return formatMessage(
    warning.laterInstallments > 0
      ? copyPt.formatRestructureWarnShortenedLater
      : copyPt.formatRestructureWarnShortened,
    lastDay,
    formatDateOnlyBR(warning.endsOn),
    warning.laterInstallments,
  );
}

function warningText(warning: Warning): string {
  const text = plainWarningText(warning);
  return "materialName" in warning && warning.materialName
    ? `${warning.materialName}. ${text}`
    : text;
}

function plainWarningText(warning: Warning): string {
  if ("resultingEndsOn" in warning) return termWarningText(warning);
  if (warning.code === "BELOW_FLOOR")
    return formatMessage(
      copyPt.formatRestructureWarnFloor,
      money(warning.baseCents),
      money(warning.floorCents),
    );
  const { sequenceNumber, dueDate } = warning;
  if ("beforeCents" in warning)
    return formatMessage(
      warning.code === "POSTED_INTEREST"
        ? copyPt.formatRestructureWarnPosted
        : copyPt.formatRestructureWarnCharges,
      sequenceNumber,
      money(warning.beforeCents),
      money(warning.afterCents),
    );
  const patterns: Record<typeof warning.code, string> = {
    OUTSIDE_TERM: copyPt.formatRestructureWarnTerm,
    PAST_DUE_DATE: copyPt.formatRestructureWarnPast,
    HAS_PAYMENTS: copyPt.formatRestructureWarnPaid,
    WAIVED: copyPt.formatRestructureWarnWaived,
  };
  return formatMessage(patterns[warning.code], sequenceNumber, formatDateOnlyBR(dueDate));
}

/** What staff must see before confirming; any screen over this preview can show it. */
export function RestructureWarnings({
  warnings,
}: {
  warnings: Preview["warnings"];
}): ReactElement | null {
  if (warnings.length === 0) return null;
  return (
    <Alert role="note" variant="warning">
      <strong>{copyPt.restructureCheckFirst}</strong>
      <ul>
        {warnings.map((warning) => (
          <li key={warningText(warning)}>{warningText(warning)}</li>
        ))}
      </ul>
    </Alert>
  );
}

export function RestructureReview({
  preview,
  reason,
  onReason,
}: {
  preview: Preview;
  reason: string;
  onReason: (value: string) => void;
}): ReactElement {
  return (
    <>
      <RestructureWarnings warnings={preview.warnings} />
      {preview.shift && <ShiftSummary shift={preview.shift} />}
      {preview.resultingEndsOn !== preview.endsOn && preview.resultingEndsOn && (
        <p className={styles.hint}>
          {copyPt.restructureEndsOn}: {preview.endsOn ? formatDateOnlyBR(preview.endsOn) : "—"} →{" "}
          <strong>{formatDateOnlyBR(preview.resultingEndsOn)}</strong>
        </p>
      )}
      {preview.orders.map((order) => (
        <OrderReview key={order.orderId ?? order.materialName ?? order.kind} order={order} />
      ))}
      <p className={styles.hint}>{copyPt.restructurePaidKept}</p>
      <NarrativeField
        name="restructure-reason"
        label={copyPt.restructureReason}
        value={reason}
        onChange={onReason}
        placeholder={copyPt.contractTermsReasonHint}
      />
    </>
  );
}

function ShiftSummary({ shift }: { shift: NonNullable<Preview["shift"]> }): ReactElement {
  const kept = shift.kept.map(
    (row) =>
      `${row.sequenceNumber} (${row.reason === "PAID" ? copyPt.restructureShiftPaid : copyPt.restructureShiftNegotiated})`,
  );
  return (
    <p>
      <strong>
        {shift.movedCount === 1
          ? copyPt.restructureShiftOne
          : formatMessage(copyPt.formatRestructureShiftMany, shift.movedCount)}
      </strong>
      {kept.length > 0 && ` ${copyPt.restructureShiftKept} ${kept.join(", ")}.`}
    </p>
  );
}

function OrderReview({ order }: { order: OrderChange }): ReactElement {
  const moved = new Set(order.moved.map((row) => row.installmentId));
  const others = order.renumbered.filter((row) => !moved.has(row.installmentId));
  return (
    <section className={styles.section} aria-label={order.materialName ?? copyPt.tuitionPayments}>
      <h3 className={styles.heading}>{order.materialName ?? copyPt.tuitionPayments}</h3>
      <ul className={styles.changes}>
        {order.moved.map((row) => (
          <MovedLine key={row.installmentId} row={row} />
        ))}
        {order.removed.map((line) => (
          <li key={line.installmentId} data-change="removed">
            <span>
              {copyPt.installment} {line.sequenceNumber} · {formatDateOnlyBR(line.dueDate)}
            </span>
            <s>{money(line.amountCents)}</s>
            {line.chargesCents > 0 && (
              <span className={styles.locked}>
                {copyPt.restructureChargesDropped} {money(line.chargesCents)}
              </span>
            )}
          </li>
        ))}
        {order.added.map((line) => (
          <li key={line.sequenceNumber} data-change="added">
            <span>
              {copyPt.installment} {line.sequenceNumber} · {formatDateOnlyBR(line.dueDate)}
            </span>
            <strong>{money(line.amountCents)}</strong>
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <p className={styles.hint}>
          {copyPt.restructureRenumbered}{" "}
          {others.map(({ from, to }) => `${from} → ${to}`).join(", ")}
        </p>
      )}
    </section>
  );
}

function MovedLine({ row }: { row: Move }): ReactElement {
  const renumbered = row.resultingSequenceNumber !== row.sequenceNumber;
  const charges = row.chargesCents + row.resultingChargesCents > 0;
  return (
    <li data-change="moved">
      <span>
        {copyPt.installment} {row.sequenceNumber}
        {renumbered &&
          ` (${formatMessage(copyPt.formatRestructureBecomes, row.resultingSequenceNumber)})`}{" "}
        · {formatDateOnlyBR(row.dueDate)}
        {row.resultingDueDate !== row.dueDate && ` → ${formatDateOnlyBR(row.resultingDueDate)}`}
      </span>
      {row.resultingAmountCents !== row.amountCents && <s>{money(row.amountCents)}</s>}
      <strong>{money(row.resultingAmountCents)}</strong>
      {charges && (
        <span className={styles.locked}>
          {row.chargesCents === row.resultingChargesCents
            ? formatMessage(copyPt.formatRestructureChargesKept, money(row.chargesCents))
            : formatMessage(
                copyPt.formatRestructureChargesChange,
                money(row.chargesCents),
                money(row.resultingChargesCents),
              )}
        </span>
      )}
    </li>
  );
}
