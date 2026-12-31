"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Merge, Split, Trash2 } from "lucide-react";
import { cn } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { CardTerms } from "./card-terms";
import { hasUnreadableInterest } from "./draft";
import type { PaymentFormState } from "./logic";
import {
  AmountEffect,
  AmountInput,
  Calculation,
  Composition,
  Due,
  effectId,
  RowExtra,
} from "./payment-amount";
import { isLocked, receiptToJoin, type PaymentLine } from "./payment-lines";
import type { ShownReceipt } from "./leaving-charges";
import { DetailToggle, PlainButton, Reveal, Value } from "./payment-parts";
import { ProofButton, ReceiptExtras } from "./payment-receipt-extras";
import { GuidedCancellation } from "./guided-cancellation";
import { LaterFacts } from "./payment-later-facts";
import { ManualCharges } from "./payment-manual-charges";
import styles from "./payment.module.css";

/** Separating a line takes the pressed button away; focus goes to a nearby amount. */
function focusAmount(selector: string): void {
  globalThis.requestAnimationFrame(() =>
    document.querySelector<HTMLInputElement>(selector)?.focus({ preventScroll: true }),
  );
}
type RowProps = LineProps & { leaving: boolean; onRemove: (id: string) => void };
type LineProps = { line: PaymentLine; state: PaymentFormState };

/** With no interest, discount or earlier receipt the field already says everything. */
function isExplained(line: PaymentLine): boolean {
  const { quote, row } = line;
  if (!quote) return false;
  return (
    quote.newInterestCents > 0 ||
    quote.discountCents > 0 ||
    row.paidAmountCents > 0 ||
    line.manual !== undefined ||
    line.punctualityGranted ||
    line.forgivenCents > 0
  );
}

/** One charge: the whole dialog is about it, so its amount leads. */
export function SingleCharge({ line, state }: LineProps): ReactElement {
  const [open, setOpen] = useState(false);
  const { quote } = line;
  const explained = isExplained(line);
  return (
    <section className={styles.single} aria-label={line.label}>
      <div className={styles.singleTop}>
        <div className="min-w-0">
          <p className={styles.singleName}>{line.student}</p>
          <p className={styles.meta}>
            {line.label} · <Due dueDate={line.row.dueDate} overdueDays={line.overdueDays} />
          </p>
        </div>
        <div className={styles.singleAmount}>
          <AmountInput line={line} state={state} hero />
          <span id={effectId(line)} className={cn(styles.effect, styles.quote)} aria-live="polite">
            <AmountEffect line={line} loading={state.loading} />
          </span>
        </div>
      </div>
      <LineError line={line} />
      <GuidedCancellation line={line} state={state} />
      <LaterFacts line={line} state={state} />
      {quote && explained && (
        <div className={cn(styles.singleCalc, styles.enter)}>
          <p className={cn(styles.meta, styles.quote)}>
            <Composition line={{ ...line, quote }} />
          </p>
          <DetailToggle
            open={open}
            onToggle={() => setOpen(!open)}
            label={copyPt.paySeeCalculation}
          >
            {open ? copyPt.payHideCalculation : copyPt.paySeeCalculation}
          </DetailToggle>
        </div>
      )}
      <Reveal open={explained && open}>
        <Calculation line={line} />
      </Reveal>
      <ManualCharges line={line} state={state} />
    </section>
  );
}

function LineError({ line }: { line: PaymentLine }): ReactElement | null {
  if (!line.error) return null;
  return (
    <p role="alert" className={cn(styles.rowError, styles.enter)}>
      {line.error}
    </p>
  );
}

/** Several charges: one line each; the detail opens inside the line. */
function ChargeRow({ line, state, leaving, onRemove }: RowProps): ReactElement {
  const [asked, setOpen] = useState(false);
  // What has to be corrected inside stays in sight.
  const open = asked || hasUnreadableInterest(line.item);
  return (
    <li
      className={styles.row}
      inert={leaving}
      data-leaving={leaving || undefined}
      data-open={open || undefined}
    >
      <div>
        <div className={styles.rowLine}>
          <p className={styles.rowName}>
            <span>{line.label}</span>
            <span className={styles.meta}>{line.student}</span>
          </p>
          <p className={cn(styles.meta, styles.rowDue)}>
            <Due dueDate={line.row.dueDate} overdueDays={line.overdueDays} short />
          </p>
          <p
            id={effectId(line)}
            className={cn(styles.meta, styles.rowExtra, styles.quote)}
            aria-live="polite"
          >
            <RowExtra line={line} loading={state.loading} />
          </p>
          <div className={styles.rowAmount}>
            <AmountInput line={line} state={state} />
          </div>
          <DetailToggle
            open={open}
            onToggle={() => setOpen(!open || hasUnreadableInterest(line.item))}
            label={formatMessage(copyPt.formatPayDetailsOf, line.label, line.student)}
          />
        </div>
        <LineError line={line} />
        <GuidedCancellation line={line} state={state} />
        <LaterFacts line={line} state={state} />
        <Reveal open={open}>
          <div className={styles.rowDetail}>
            <Calculation line={line} />
            <ManualCharges line={line} state={state} />
            <RowActions
              line={line}
              state={state}
              onRemove={() => onRemove(line.row.installmentId)}
            />
          </div>
        </Reveal>
        {line.quote && (
          <span className="sr-only">
            {formatMessage(copyPt.formatOutstanding, money(line.quote.balanceCents))}
          </span>
        )}
      </div>
    </li>
  );
}

function RowActions({ line, state, onRemove }: LineProps & { onRemove: () => void }): ReactElement {
  const { item } = line;
  const siblings = state.draft.items.filter((other) => other.receiptId === item.receiptId).length;
  const canSplit = siblings > 1 && !state.proofs[item.receiptId]?.file;
  const target = receiptToJoin(item, state);
  const move = (receiptId: string): void => {
    state.dispatch({ type: "split", id: line.row.installmentId, receiptId });
    focusAmount(`input[name="received-${line.row.installmentId}"]`);
  };
  return (
    <div className={styles.rowActions}>
      {canSplit && (
        <>
          <ProofButton
            label={copyPt.payProofOfThisOnly}
            payer={line.row.payer.name}
            disabled={isLocked(state)}
            onFile={(file) => state.attachItemProof(item, file)}
            onError={(message) => state.setProofError(item.receiptId, message)}
          />
          <PlainButton onClick={() => move(crypto.randomUUID())}>
            <Split aria-hidden /> {copyPt.payPaidSeparately}
          </PlainButton>
        </>
      )}
      {target && (
        <PlainButton onClick={() => move(target)}>
          <Merge aria-hidden /> {copyPt.payJoinReceipt}
        </PlainButton>
      )}
      <PlainButton onClick={onRemove}>
        <Trash2 aria-hidden /> {copyPt.payTakeOffList}
      </PlainButton>
    </div>
  );
}

/** Payer headings only appear when the money came in more than one receipt. */
export function ChargeList({
  receipts,
  state,
  onRemove,
}: {
  receipts: ShownReceipt[];
  state: PaymentFormState;
  onRemove: (id: string) => void;
}): ReactElement {
  return (
    <div className={styles.list}>
      {receipts.map((receipt) => (
        <section key={receipt.commandId} aria-label={receipt.payer} className={styles.group}>
          {receipts.length > 1 && <GroupHeading receipt={receipt} state={state} />}
          <ul>
            {receipt.lines.map((line) => (
              <ChargeRow
                key={line.row.installmentId}
                line={line}
                state={state}
                leaving={receipt.leaving.has(line.row.installmentId)}
                onRemove={onRemove}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function GroupHeading({
  receipt,
  state,
}: {
  receipt: ShownReceipt;
  state: PaymentFormState;
}): ReactElement {
  return (
    <div className={styles.groupHeading} inert={receipt.leaving.size === receipt.lines.length}>
      <h3>{receipt.payer}</h3>
      <ReceiptExtras receipt={receipt} state={state} compact />
      <Value className={styles.groupTotal}>{money(receipt.chargedCents)}</Value>
      <div className={styles.groupCard}>
        <Reveal open={state.draft.externalFinancing}>
          <CardTerms receipt={receipt} state={state} />
        </Reveal>
      </div>
    </div>
  );
}
