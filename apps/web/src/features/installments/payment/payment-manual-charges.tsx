"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useId, useState, type ReactElement } from "react";
import { Plus } from "lucide-react";
import { manualInterestCents, manualInterestRate } from "@lazuli/domain";
import { Checkbox, CurrencyInput, Input } from "@lazuli/ui";
import { MAX_INTEREST_PCT } from "@lazuli/validators";
import { formatBRLFromCents as money } from "~/lib/format";
import { hasUnreadableInterest, parsePct, type DraftCharges } from "./draft";
import type { PaymentFormState } from "./logic";
import { isLocked, type PaymentLine } from "./payment-lines";
import { PlainButton } from "./payment-parts";
import styles from "./payment.module.css";

const pct = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Basis = NonNullable<PaymentLine["basis"]>;

/** The interest in cents, from the amount typed or from the percentage over the balance. */
function typedInterest(
  line: PaymentLine,
  basis: Basis,
): { cents: number; fromPct: boolean } | null {
  const charges = line.item.charges;
  const typedCents = charges?.interestCents ?? null;
  if (typedCents !== null) return { cents: typedCents, fromPct: false };
  const typedPct = parsePct(charges?.interestPct);
  if (typedPct === null) return null;
  return {
    cents: manualInterestCents({ pct: typedPct, basisCents: basis.basisCents }),
    fromPct: true,
  };
}

/** What the typed interest stands for, worked out while it is typed. */
export function interestHint(line: PaymentLine): string | null {
  const basis = line.basis;
  if (!basis || basis.basisCents <= 0) return null;
  const typed = typedInterest(line, basis);
  if (!typed) return null;
  const { cents, fromPct } = typed;
  const replaced =
    basis.contractInterestCents > 0
      ? formatMessage(copyPt.formatPayInterestReplaces, money(basis.contractInterestCents))
      : null;
  if (cents === 0) return [copyPt.payZeroInterest, replaced].filter(Boolean).join(" · ");
  const rate = manualInterestRate({
    interestCents: cents,
    basisCents: basis.basisCents,
    overdueDays: basis.overdueDays,
  });
  if (!rate) return null;
  const parts = [
    fromPct
      ? formatMessage(copyPt.formatPayInterestEquals, money(cents))
      : formatMessage(copyPt.formatPayInterestShare, pct.format(rate.pct)),
    rate.monthlyPct === null
      ? null
      : formatMessage(copyPt.formatPayInterestMonthly, pct.format(rate.monthlyPct)),
    replaced,
  ];
  return parts.filter(Boolean).join(" · ");
}

function hasTypedCharges(charges: DraftCharges): boolean {
  // A typed zero is a choice as much as an amount.
  if (typeof charges.lateFeeCents === "number" || typeof charges.interestCents === "number")
    return true;
  return [charges.interestPct, charges.grantPunctualityDiscount, charges.forgiveCharges].some(
    Boolean,
  );
}

/** Fine and interest typed at the counter for one charge; closed until somebody needs it. */
export function ManualCharges({
  line,
  state,
}: {
  line: PaymentLine;
  state: PaymentFormState;
}): ReactElement {
  const charges = line.item.charges ?? {};
  const [asked, setOpen] = useState(false);
  // The agreed fee only arrives with the quote.
  const open = asked || hasTypedCharges(charges);
  const hintId = useId();
  const id = line.row.installmentId;
  const change = (value: DraftCharges): void =>
    state.dispatch({ type: "charges", id, value: { ...charges, ...value } });
  if (!open)
    return (
      <div>
        <PlainButton disabled={isLocked(state)} onClick={() => setOpen(true)}>
          <Plus aria-hidden /> {copyPt.payAddFeeAndInterest}
        </PlainButton>
      </div>
    );
  return (
    <fieldset className={styles.manualCharges} disabled={isLocked(state)}>
      <legend className="sr-only">{copyPt.payAddFeeAndInterest}</legend>
      <label className={styles.manualField}>
        <span className={styles.meta}>{copyPt.payLateFee}</span>
        <CurrencyInput
          name={`late-fee-${id}`}
          size="sm"
          autoComplete="off"
          className="w-28 text-right font-numeric"
          value={charges.lateFeeCents ?? null}
          onValueChange={(value) => change({ lateFeeCents: value })}
        />
      </label>
      <label className={styles.manualField}>
        <span className={styles.meta}>{copyPt.interestCharges}</span>
        <CurrencyInput
          name={`interest-${id}`}
          size="sm"
          autoComplete="off"
          aria-describedby={hintId}
          className="w-28 text-right font-numeric"
          value={charges.interestCents ?? null}
          onValueChange={(value) => change({ interestCents: value, interestPct: "" })}
        />
      </label>
      <label className={styles.manualField}>
        <span className={styles.meta}>{copyPt.payInterestPct}</span>
        <Input
          name={`interest-pct-${id}`}
          size="sm"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          aria-describedby={hintId}
          className="w-20 text-right font-numeric"
          value={charges.interestPct ?? ""}
          invalid={hasUnreadableInterest(line.item)}
          onChange={(event) =>
            change({ interestPct: event.currentTarget.value, interestCents: null })
          }
        />
      </label>
      <InterestNote id={hintId} line={line} />
      <ChargeChoices line={line} charges={charges} onChange={change} />
    </fieldset>
  );
}

/** Under the fields: what the typed interest stands for, or why it cannot be used. */
function InterestNote({ id, line }: { id: string; line: PaymentLine }): ReactElement {
  const invalid = hasUnreadableInterest(line.item);
  return (
    <p id={id} className={styles.manualHint} data-invalid={invalid || undefined} aria-live="polite">
      {invalid
        ? formatMessage(copyPt.formatPayInterestPctInvalid, MAX_INTEREST_PCT)
        : interestHint(line)}
    </p>
  );
}

function offersDiscount({ basis, quote }: PaymentLine, granted: boolean): boolean {
  const offered = (basis?.punctualityDiscountCents ?? 0) > 0;
  return offered && (granted || (quote?.discountCents ?? 0) === 0);
}

/**
 * Two independent choices: the contract's punctuality discount on a late payment, offered only
 * when the normal rule does not already grant it, and forgiving the charges, only when there are any.
 */
function ChargeChoices({
  line,
  charges,
  onChange,
}: {
  line: PaymentLine;
  charges: DraftCharges;
  onChange: (value: DraftCharges) => void;
}): ReactElement | null {
  const id = line.row.installmentId;
  const granted = charges.grantPunctualityDiscount === true;
  const forgiven = charges.forgiveCharges === true;
  const canGrant = offersDiscount(line, granted);
  const canForgive = forgiven || (line.quote?.outstandingChargesCents ?? 0) > 0;
  if (!canGrant && !canForgive) return null;
  return (
    <div className={styles.manualChoices}>
      {canGrant && (
        <label className={styles.manualChoice}>
          <Checkbox
            name={`grant-punctuality-${id}`}
            checked={granted}
            onCheckedChange={(checked) => onChange({ grantPunctualityDiscount: checked })}
          />
          {copyPt.payGrantPunctuality}
        </label>
      )}
      {canForgive && (
        <label className={styles.manualChoice}>
          <Checkbox
            name={`forgive-charges-${id}`}
            checked={forgiven}
            onCheckedChange={(checked) => onChange({ forgiveCharges: checked })}
          />
          {copyPt.payForgiveCharges}
        </label>
      )}
    </div>
  );
}
