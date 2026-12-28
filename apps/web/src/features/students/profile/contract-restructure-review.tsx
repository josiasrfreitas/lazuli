import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { Alert } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { formatMessage } from "../../../i18n/format-message";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import type { ScheduleTotal } from "./contract-schedule-model";
import styles from "./contract-restructure.module.css";

type Preview = RouterOutputs["finance"]["previewContractRestructure"];
type OrderChange = Preview["orders"][number];
type Move = OrderChange["moved"][number];
type Warning = Preview["warnings"][number];

/** What was paid and what stays owed in tuition, beside the button that moves the draft forward. */
export function RestructureTotal({ total }: { total: ScheduleTotal }): ReactElement {
  const { paidCents, openBeforeCents, openAfterCents } = total;
  return (
    <p className={styles.total} role="status">
      <span>{copyPt.scheduleAlreadyPaid}</span>
      <strong>{money(paidCents)}</strong>
      <span>{copyPt.scheduleOpenWithoutCharges}</span>
      <strong>
        {openAfterCents === openBeforeCents
          ? money(openBeforeCents)
          : `${money(openBeforeCents)} → ${money(openAfterCents)}`}
      </strong>
      <span>{openDifference(openAfterCents - openBeforeCents)}</span>
    </p>
  );
}

function openDifference(cents: number): string {
  if (cents === 0) return "";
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

export function RestructureReview({ preview }: { preview: Preview }): ReactElement {
  return (
    <>
      <RestructureWarnings warnings={preview.warnings} />
      {preview.shift && <KeptInPlace rows={preview.shift.kept} />}
      {preview.resultingEndsOn !== preview.endsOn && preview.resultingEndsOn && (
        <p className={styles.hint}>
          {copyPt.restructureEndsOn}: {preview.endsOn ? formatDateOnlyBR(preview.endsOn) : "—"} →{" "}
          <strong>{formatDateOnlyBR(preview.resultingEndsOn)}</strong>
        </p>
      )}
      {preview.orders.map((order) => (
        <OrderReview key={order.orderId ?? order.materialName ?? order.kind} order={order} />
      ))}
      {preview.orders.length > 0 && <p className={styles.hint}>{copyPt.restructurePaidKept}</p>}
    </>
  );
}

/** Installments a sequence leaves behind, and why. */
export function KeptInPlace({
  rows,
}: {
  rows: readonly { sequenceNumber: number; reason: "PAID" | "NEGOTIATED" }[];
}): ReactElement | null {
  if (rows.length === 0) return null;
  const kept = rows.map(
    ({ sequenceNumber, reason }) =>
      `${sequenceNumber} (${reason === "PAID" ? copyPt.restructureShiftPaid : copyPt.restructureShiftNegotiated})`,
  );
  return (
    <p className={styles.hint}>
      {copyPt.restructureShiftKept} {kept.join(", ")}.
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
