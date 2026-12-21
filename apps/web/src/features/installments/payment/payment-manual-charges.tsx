"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useId, useState, type ReactElement } from "react";
import { Plus } from "lucide-react";
import { manualInterestCents, manualInterestRate } from "@lazuli/domain";
import { Checkbox, CurrencyInput, Input, Label } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { parsePct, type DraftCharges } from "./draft";
import type { PaymentFormState } from "./logic";
import { isLocked, type PaymentLine } from "./payment-lines";
import { PlainButton } from "./payment-parts";
import styles from "./payment.module.css";

const pct = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Basis = NonNullable<PaymentLine["basis"]>;

/** The interest in cents, from the amount typed or from the percentage over the balance. */
function typedInterest(line: PaymentLine, basis: Basis): { cents: number; fromPct: boolean } {
  const charges = line.item.charges;
  const typedCents = charges?.interestCents ?? null;
  if (typedCents !== null) return { cents: typedCents, fromPct: false };
  const typedPct = parsePct(charges?.interestPct);
  if (typedPct === null) return { cents: 0, fromPct: false };
  return {
    cents: manualInterestCents({ pct: typedPct, basisCents: basis.basisCents }),
    fromPct: true,
  };
}

/** What the typed interest stands for, worked out while it is typed. */
export function interestHint(line: PaymentLine): string | null {
  const basis = line.basis;
  if (!basis || basis.basisCents <= 0) return null;
  const { cents, fromPct } = typedInterest(line, basis);
  const rate =
    cents > 0
      ? manualInterestRate({
          interestCents: cents,
          basisCents: basis.basisCents,
          overdueDays: basis.overdueDays,
        })
      : null;
  if (!rate) return null;
  const parts = [
    fromPct
      ? formatMessage(copyPt.formatPayInterestEquals, money(cents))
      : formatMessage(copyPt.formatPayInterestShare, pct.format(rate.pct)),
    rate.monthlyPct === null
      ? null
      : formatMessage(copyPt.formatPayInterestMonthly, pct.format(rate.monthlyPct)),
    basis.contractInterestCents > 0
      ? formatMessage(copyPt.formatPayInterestReplaces, money(basis.contractInterestCents))
      : null,
  ];
  return parts.filter(Boolean).join(" · ");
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
  const typed =
    Boolean(charges.lateFeeCents) ||
    Boolean(charges.interestCents) ||
    Boolean(charges.interestPct) ||
    Boolean(charges.grantPunctualityDiscount);
  const [open, setOpen] = useState(typed);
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
  const hint = interestHint(line);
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
          onChange={(event) =>
            change({ interestPct: event.currentTarget.value, interestCents: null })
          }
        />
      </label>
      <p id={hintId} className={styles.manualHint} aria-live="polite">
        {hint}
      </p>
      <PunctualityChoice line={line} charges={charges} onChange={change} />
    </fieldset>
  );
}

/**
 * Opt-in: the contract's punctuality discount on a late payment, keeping or forgiving the charges.
 * Offered only when the contract has a discount the normal rule does not already grant.
 */
function PunctualityChoice({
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
  const offered = (line.basis?.punctualityDiscountCents ?? 0) > 0;
  if (!offered || (!granted && (line.quote?.discountCents ?? 0) > 0)) return null;
  return (
    <div className={styles.manualChoices}>
      <span className={styles.manualChoice}>
        <Checkbox
          id={`grant-punctuality-${id}`}
          checked={granted}
          onCheckedChange={(checked) =>
            onChange({ grantPunctualityDiscount: checked === true, forgiveCharges: false })
          }
        />
        <Label htmlFor={`grant-punctuality-${id}`}>{copyPt.payGrantPunctuality}</Label>
      </span>
      {granted && (
        <span className={styles.manualChoice}>
          <Checkbox
            id={`forgive-charges-${id}`}
            checked={charges.forgiveCharges === true}
            onCheckedChange={(checked) => onChange({ forgiveCharges: checked === true })}
          />
          <Label htmlFor={`forgive-charges-${id}`}>{copyPt.payForgiveCharges}</Label>
        </span>
      )}
    </div>
  );
}
