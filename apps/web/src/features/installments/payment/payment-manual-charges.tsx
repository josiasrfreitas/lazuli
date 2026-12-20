"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useId, useState, type ReactElement } from "react";
import { Plus } from "lucide-react";
import { manualInterestCents, manualInterestRate } from "@lazuli/domain";
import { CurrencyInput, Input } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { parsePct, type DraftCharges } from "./draft";
import type { PaymentFormState } from "./logic";
import { isLocked, type PaymentLine } from "./payment-lines";
import { PlainButton } from "./payment-parts";
import styles from "./payment.module.css";

const pct = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** What the typed interest stands for, worked out while it is typed. */
export function interestHint(line: PaymentLine): string | null {
  const charges = line.item.charges;
  const basis = line.basis;
  if (!basis || basis.basisCents <= 0) return null;
  const typedPct = parsePct(charges?.interestPct);
  const cents =
    charges?.interestCents ??
    (typedPct === null ? 0 : manualInterestCents({ pct: typedPct, basisCents: basis.basisCents }));
  if (!cents) return null;
  const rate = manualInterestRate({
    interestCents: cents,
    basisCents: basis.basisCents,
    overdueDays: basis.overdueDays,
  });
  if (!rate) return null;
  const share =
    typedPct !== null && (charges?.interestCents ?? null) === null
      ? formatMessage(copyPt.formatPayInterestEquals, money(cents))
      : formatMessage(copyPt.formatPayInterestShare, pct.format(rate.pct));
  const monthly =
    rate.monthlyPct === null
      ? ""
      : ` · ${formatMessage(copyPt.formatPayInterestMonthly, pct.format(rate.monthlyPct))}`;
  const replaced =
    basis.contractInterestCents > 0
      ? ` · ${formatMessage(copyPt.formatPayInterestReplaces, money(basis.contractInterestCents))}`
      : "";
  return `${share}${monthly}${replaced}`;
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
    Boolean(charges.lateFeeCents) || Boolean(charges.interestCents) || Boolean(charges.interestPct);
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
      <legend className="sr-only">{copyPt.payFeeAndInterest}</legend>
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
        <span className={styles.meta}>{copyPt.payInterest}</span>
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
    </fieldset>
  );
}
