"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useId, type ReactElement } from "react";
import { RotateCcw } from "lucide-react";
import { CARD_FEE_BEARERS, type CardFeeBearer } from "@lazuli/domain";
import {
  Button,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatPct, type FeeSource, type ReceiptFee } from "./card-fee";
import type { PaymentFormState } from "./logic";
import { isLocked, type PaymentReceipt } from "./payment-lines";
import { Tip, Value } from "./payment-parts";
import cardStyles from "./card-terms.module.css";
import styles from "./payment.module.css";

const MAX_PCT_LENGTH = 7;
type FeeProps = { id: string; fee: ReceiptFee; state: PaymentFormState };

export function FeeField({ id, fee, state }: FeeProps): ReactElement {
  const invalid = !fee.command && (fee.source === "edited" || state.revision > 0);
  return (
    <div className={cardStyles.pctField}>
      <Field>
        <Label>{copyPt.cardFee}</Label>
        <div className={cardStyles.pctInput}>
          <Input
            name={`card-fee-${id}`}
            autoComplete="off"
            inputMode="decimal"
            placeholder="10"
            size="sm"
            className="font-numeric"
            maxLength={MAX_PCT_LENGTH}
            value={fee.text}
            invalid={invalid}
            onChange={(event) =>
              state.dispatch({
                type: "cardFee",
                id,
                pct: event.target.value.replace(".", ",").replaceAll(/[^\d,]/gu, ""),
              })
            }
          />
          <span aria-hidden>%</span>
          {fee.source === "edited" && (
            <span className={styles.enter}>
              <Tip label={copyPt.payFeeReset}>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={copyPt.payFeeReset}
                  onClick={() => state.dispatch({ type: "cardFee", id, pct: null })}
                >
                  <RotateCcw aria-hidden />
                </Button>
              </Tip>
            </span>
          )}
        </div>
        {invalid && <FieldError match>{copyPt.payFeeInvalid}</FieldError>}
      </Field>
    </div>
  );
}

const BEARERS: Record<CardFeeBearer, string> = { STUDENT: copyPt.student, SCHOOL: copyPt.school };

export function FeeBearerField({ id, fee, state }: FeeProps): ReactElement {
  const label = useId();
  return (
    <div className={cardStyles.bearerField}>
      <span id={label} className={styles.label}>
        {copyPt.payFeeBearer}
      </span>
      <SegmentedControl
        size="sm"
        aria-labelledby={label}
        value={fee.bearer}
        disabled={isLocked(state)}
        onValueChange={(value) => {
          const bearer = CARD_FEE_BEARERS.find((entry) => entry === value);
          if (bearer) state.dispatch({ type: "feeBearer", id, value: bearer });
        }}
      >
        {CARD_FEE_BEARERS.map((bearer) => (
          <SegmentedControlItem key={bearer} value={bearer}>
            {BEARERS[bearer]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

const SOURCES: Record<FeeSource, string> = {
  agreed: copyPt.payFeeAgreed,
  configured: copyPt.payFeeConfigured,
  edited: copyPt.payFeeEdited,
  missing: copyPt.payFeeNotConfigured,
};

/** Where the percentage came from and what it takes; both ends of the sum are named. */
export function FeeNote({
  fee,
  amountCents,
}: {
  fee: ReceiptFee;
  amountCents: number;
}): ReactElement {
  return (
    <>
      {[SOURCES[fee.source], agreedNote(fee), takenNote(fee, amountCents)]
        .filter(Boolean)
        .join(" ")}
    </>
  );
}

function agreedNote({ source, elsewhere }: ReceiptFee): string | null {
  if (!elsewhere || source === "edited") return null;
  if (elsewhere.reason === "conflict") return copyPt.payFeeConflict;
  const { pct, times } = elsewhere;
  return formatMessage(
    copyPt.formatPayFeeAgreedFor,
    formatPct(pct),
    times === 1 ? copyPt.payFeeUpfront : formatMessage(copyPt.formatPayTimes, times),
  );
}

function takenNote(fee: ReceiptFee, amountCents: number): string | null {
  const { booksCents, feeCents, text } = fee;
  if (!fee.command || booksCents === 0) return null;
  const mixed = booksCents !== amountCents;
  if (fee.bearer === "SCHOOL")
    return formatMessage(
      mixed ? copyPt.formatPayFeeSchoolBooks : copyPt.formatPayFeeSchool,
      money(feeCents),
      text,
      money(booksCents),
    );
  return formatMessage(
    mixed ? copyPt.formatPayFeeStudentBooks : copyPt.formatPayFeeStudent,
    text,
    money(booksCents + feeCents),
    money(booksCents),
  );
}

/** With a fee the two sides no longer see the same amount. */
export function FeeSplit({ receipts }: { receipts: PaymentReceipt[] }): ReactElement {
  const charged = receipts.reduce((sum, receipt) => sum + receipt.chargedCents, 0);
  const school = receipts.reduce(
    (sum, receipt) => sum + (receipt.fee?.schoolCents ?? receipt.amountCents),
    0,
  );
  return (
    <dl className={cardStyles.split} aria-live="polite">
      <div>
        <dt>{copyPt.studentPays}</dt>
        <dd>
          <Value>{money(charged)}</Value>
        </dd>
      </div>
      <div>
        <dt>{copyPt.schoolReceives}</dt>
        <dd>
          <Value>{money(school)}</Value>
        </dd>
      </div>
    </dl>
  );
}
