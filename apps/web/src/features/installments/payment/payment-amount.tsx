"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { cn, CurrencyInput } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import type { PaymentFormState } from "./logic";
import { chargedInterestCents, type PaymentLine } from "./payment-lines";
import { Value } from "./payment-parts";
import styles from "./payment.module.css";

export function Due({
  dueDate,
  overdueDays: days,
  short = false,
}: {
  dueDate: string;
  overdueDays: number;
  short?: boolean;
}): ReactElement {
  const date = formatDateOnlyBR(dueDate);
  const verb = days > 0 ? copyPt.formatPayWasDue : copyPt.formatPayIsDue;
  return (
    <span className="font-numeric">
      {short ? date : formatMessage(verb, date)}
      {days > 0 && (
        <span className={styles.late}>
          {" · "}
          {formatMessage(days === 1 ? copyPt.formatPayDay : copyPt.formatDays, days)}
        </span>
      )}
    </span>
  );
}

export const effectId = (line: PaymentLine): string => `effect-${line.row.installmentId}`;

export function AmountInput({
  line,
  state,
  hero = false,
}: {
  line: PaymentLine;
  state: PaymentFormState;
  hero?: boolean;
}): ReactElement {
  return (
    <CurrencyInput
      name={`received-${line.row.installmentId}`}
      aria-label={formatMessage(copyPt.formatPayAmountOf, line.label, line.student)}
      aria-describedby={effectId(line)}
      autoComplete="off"
      placeholder={copyPt.r000}
      size="sm"
      className={cn("text-right font-numeric", hero && "font-semibold")}
      value={line.amount}
      invalid={line.invalid || line.error !== null}
      onValueChange={(value) =>
        state.dispatch({ type: "amount", id: line.row.installmentId, value })
      }
    />
  );
}

/** Says what the typed amount does to the charge, and nothing when it simply settles it. */
export function AmountEffect({
  line,
  loading,
}: {
  line: PaymentLine;
  loading: boolean;
}): ReactElement | null {
  const { quote, invalid } = line;
  if (!quote)
    return (
      <span className={styles.meta}>
        {loading ? copyPt.calculating : copyPt.unavailablePreview}
      </span>
    );
  if (quote.settlementCents === 0)
    return <Value className="text-destructive">{copyPt.payAlreadySettled}</Value>;
  if (invalid)
    return (
      <Value className="text-destructive">
        {formatMessage(copyPt.formatPayUpTo, money(quote.settlementCents))}
      </Value>
    );
  if (quote.remainingCents > 0)
    return (
      <Value className="text-warning">
        {formatMessage(copyPt.formatPayMissing, money(quote.remainingCents))}
      </Value>
    );
  return null;
}

/** Late fee and interest in one amount, named by what is in it. */
function rowCharges({
  interestCents,
  lateFeeCents,
}: {
  interestCents: number;
  lateFeeCents: number;
}): string {
  if (lateFeeCents <= 0) return formatMessage(copyPt.formatPayRowInterest, money(interestCents));
  if (interestCents <= 0) return formatMessage(copyPt.formatPayLateFeePart, money(lateFeeCents));
  return formatMessage(copyPt.formatPayRowFees, money(interestCents + lateFeeCents));
}

/** The one fact that explains a row's amount: what is missing, the interest or the discount. */
export function RowExtra({
  line,
  loading,
}: {
  line: PaymentLine;
  loading: boolean;
}): ReactElement | null {
  const { quote, invalid } = line;
  if (!quote || invalid || quote.settlementCents === 0 || quote.remainingCents > 0)
    return <AmountEffect line={line} loading={loading} />;
  if (line.forgivenCents > 0)
    return <Value>{formatMessage(copyPt.formatPayForgivenPart, money(line.forgivenCents))}</Value>;
  const interestCents = chargedInterestCents({ ...line, quote });
  const lateFeeCents = line.manual?.lateFeeCents ?? 0;
  if (interestCents + lateFeeCents > 0)
    return <Value>{rowCharges({ interestCents, lateFeeCents })}</Value>;
  if (quote.discountCents > 0)
    return (
      <Value className="text-success">
        {formatMessage(copyPt.formatPayRowDiscount, money(quote.discountCents))}
      </Value>
    );
  return null;
}

type CompositionInput = Pick<
  PaymentLine,
  "manual" | "basis" | "punctualityGranted" | "forgivenCents"
> & { quote: NonNullable<PaymentLine["quote"]> };

/** Typed fine and interest are shown over the balance they were measured against. */
function composedBalanceCents({
  quote,
  manual,
  basis,
  punctualityGranted,
  forgivenCents,
}: CompositionInput): number {
  const typed = manual !== undefined || punctualityGranted || forgivenCents > 0;
  return typed && basis ? basis.basisCents : quote.balanceCents;
}

/** How the amount is made up, in words; zero parts are left out. */
export function Composition({ line }: { line: CompositionInput }): ReactElement {
  const { quote, manual, forgivenCents } = line;
  const interestCents = chargedInterestCents(line);
  const lateFeeCents = manual?.lateFeeCents ?? 0;
  return (
    <span className="font-numeric">
      {money(composedBalanceCents(line))}
      {interestCents > 0 && ` ${formatMessage(copyPt.formatPayInterestPart, money(interestCents))}`}
      {lateFeeCents > 0 && ` ${formatMessage(copyPt.formatPayLateFeePart, money(lateFeeCents))}`}
      {forgivenCents > 0 && ` ${formatMessage(copyPt.formatPayForgivenPart, money(forgivenCents))}`}
      {quote.discountCents > 0 && (
        <span className="text-success">
          {" "}
          {formatMessage(copyPt.formatPayDiscountPart, money(quote.discountCents))}
        </span>
      )}
    </span>
  );
}

type Entry = { term: string; detail: string };

function interestEntries(line: PaymentLine): Entry[] {
  const { interest, quote } = line;
  if (!interest || !quote) return [];
  const rate = interest.monthlyPct.toLocaleString("pt-BR");
  const entries = interest.periods.map((period) => ({
    term: formatMessage(
      copyPt.formatPayInterestPeriod,
      formatDateOnlyBR(period.from),
      formatDateOnlyBR(period.through),
    ),
    detail: formatMessage(
      copyPt.formatPayPeriodDetail,
      formatMessage(period.days === 1 ? copyPt.formatPayDay : copyPt.formatDays, period.days),
      money(period.principalCents),
      rate,
    ),
  }));
  if (interest.postedInterestCents > 0)
    entries.push({
      term: copyPt.payPostedInterest,
      detail: formatMessage(
        copyPt.formatPayPosted,
        money(interest.accruedInterestCents),
        money(interest.postedInterestCents),
        money(quote.newInterestCents),
      ),
    });
  return entries;
}

function noInterest(line: PaymentLine): Entry {
  const late = line.overdueDays > 0;
  const onTime = late ? copyPt.payNoneOnDate : copyPt.payOnTime;
  return {
    term: late ? copyPt.payOverdueNoInterest : copyPt.payNoInterest,
    detail: line.row.origin === "MATERIAL" ? copyPt.payBooksNoInterest : onTime,
  };
}

/** Everything that used to stay open on screen: periods, posted interest, past receipts. */
export function Calculation({ line }: { line: PaymentLine }): ReactElement {
  const paid = line.row.paidAmountCents;
  const entries = interestEntries(line);
  if (paid > 0) entries.push({ term: copyPt.payAlreadyReceived, detail: money(paid) });
  if (entries.length === 0) entries.push(noInterest(line));
  return (
    <dl className={cn(styles.calculation, styles.quote)}>
      {entries.map((entry) => (
        <div key={entry.term}>
          <dt>{entry.term}</dt>
          <dd>{entry.detail}</dd>
        </div>
      ))}
    </dl>
  );
}
