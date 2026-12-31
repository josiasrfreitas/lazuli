"use client";
import { installmentAmounts } from "@lazuli/domain";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import {
  Field,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { FeeBearerField, FeeField, FeeNote } from "./card-fee-fields";
import { receiptInstallmentCount } from "./draft";
import type { PaymentFormState } from "./logic";
import { isLocked, type PaymentReceipt } from "./payment-lines";
import styles from "./card-terms.module.css";

const USUAL_CARD_TIMES = 12;
const OTHER = "other";
const MAX_TIMES_DIGITS = 3;
type ReceiptProps = { receipt: PaymentReceipt; state: PaymentFormState };

/** Every card receipt says in how many times; the fee only exists when there are books in it. */
export function CardTerms({ receipt, state }: ReceiptProps): ReactElement {
  const { fee } = receipt;
  return (
    <div className={styles.card} data-compact={fee ? undefined : true}>
      <div className={styles.cardFields}>
        <TimesField receipt={receipt} state={state} />
        {fee && (
          <>
            <FeeField id={receipt.commandId} fee={fee} state={state} />
            <FeeBearerField id={receipt.commandId} fee={fee} state={state} />
          </>
        )}
      </div>
      <p className={styles.cardNote} aria-live="polite">
        {fee ? (
          <FeeNote fee={fee} amountCents={receipt.amountCents} />
        ) : (
          `${copyPt.payNoFeeTuition} ${copyPt.theSchoolReceivesASinglePayment}`
        )}
      </p>
    </div>
  );
}

/** The usual numbers are one choice away; any other can be typed. */
function TimesField({ receipt, state }: ReceiptProps): ReactElement {
  const text = receiptInstallmentCount(state.draft, receipt.commandId);
  const count = Number(text);
  const [other, setOther] = useState(count > USUAL_CARD_TIMES);
  const change = (value: string): void =>
    state.dispatch({ type: "externalInstallments", id: receipt.commandId, value });
  if (other) return <OtherTimes text={text} receipt={receipt} state={state} onChange={change} />;
  return (
    <div className={styles.timesField}>
      <Field>
        <Label>{copyPt.byCard}</Label>
        <Select
          value={String(count)}
          onValueChange={(value) => {
            if (value === OTHER) setOther(true);
            else change(String(value));
          }}
        >
          <SelectTrigger size="sm" aria-label={copyPt.cardInstallments} disabled={isLocked(state)}>
            <SelectValue>{() => timesLabel(count, receipt.chargedCents)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: USUAL_CARD_TIMES }, (_slot, index) => (
              <SelectItem key={index} value={String(index + 1)}>
                {index === 0 ? copyPt.upfront : formatMessage(copyPt.formatPayTimes, index + 1)}
              </SelectItem>
            ))}
            <SelectItem value={OTHER}>{copyPt.payOtherTimes}</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

function OtherTimes({
  text,
  receipt,
  state,
  onChange,
}: ReceiptProps & { text: string; onChange: (value: string) => void }): ReactElement {
  const count = Number(text);
  return (
    <div className={styles.timesField}>
      <Field>
        <Label>{copyPt.byCard}</Label>
        <div className={styles.otherTimes}>
          <Input
            name={`times-${receipt.commandId}`}
            aria-label={copyPt.cardInstallments}
            autoComplete="off"
            autoFocus
            size="sm"
            inputMode="numeric"
            maxLength={MAX_TIMES_DIGITS}
            placeholder={copyPt.payOtherTimes}
            className="font-numeric"
            value={text}
            invalid={state.revision > 0 && count < 1}
            onFocus={(event) => event.target.select()}
            onChange={(event) => onChange(event.target.value.replaceAll(/\D/gu, ""))}
          />
          <span className={styles.cardNote} aria-live="polite">
            {count > 1 && timesLabel(count, receipt.chargedCents)}
          </span>
        </div>
      </Field>
    </div>
  );
}

/** Parts that do not divide evenly say so: the last one takes the cents left over. */
export function timesLabel(count: number, totalCents: number): string {
  if (count <= 1) return copyPt.upfront;
  const { installmentCents: part, lastInstallmentCents: last } = installmentAmounts(
    totalCents,
    count,
  );
  return last === part
    ? formatMessage(copyPt.formatPayTimesOf, count, money(part))
    : formatMessage(copyPt.formatPayTimesLast, count, money(part), money(last));
}
