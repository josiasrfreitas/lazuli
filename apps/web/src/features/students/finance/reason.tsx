import { useEffect, useRef, type ReactElement } from "react";
import { Input } from "@lazuli/ui";
import { enrollmentOf, termOf, type Charge, type LedgerFacts } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Field } from "./inputs";
import type { Ledger } from "./use-ledger-saving";
import { formatBRLFromCents as money } from "~/lib/format";
import { useLedger } from "./store";
import styles from "./panel.module.css";

export type Deed = "cents" | "cancel" | "remove" | "undo";
const SHORT = 3;
/** A discount of one charge alone always says why. */
export const DISCOUNT_REASON = SHORT;
const CONTRACT_AMOUNT = 5;
const MAX = 300;

/** How many letters the reason needs, as the API asks today; zero is a deed that needs none. */
export function reasonLength(
  deed: Deed,
  { ledger, rows }: { ledger: Pick<LedgerFacts, "enrollments">; rows: readonly Charge[] },
): number {
  if (deed === "cancel" || deed === "undo") return SHORT;
  const ofContract = ({ kind, enrollmentId }: Charge): boolean =>
    kind === "TUITION" &&
    ledger.enrollments.some(({ id, contractId }) => id === enrollmentId && contractId !== null);
  if (deed === "cents") return rows.some((row) => ofContract(row)) ? CONTRACT_AMOUNT : 0;
  return rows.every((row) => ofContract(row)) ? 0 : SHORT;
}
export function reasonGiven(reason: string, length: number): boolean {
  return reason.trim().length >= length;
}
/** The reason goes with the sentence that stays in the history. */
export function withReason(text: string, reason: string): string {
  const said = reason.trim();
  return said ? formatMessage(copyPt.ledgerWithReason, text, said) : text;
}

const discountOf = (charge: Charge | null): number =>
  (charge?.own.discount ?? 0) + (charge?.settled?.forgiven ?? 0);
/** What was written when the discount this charge has now was given. */
export function discountReason(
  { changes, charges }: Pick<Ledger, "changes" | "charges">,
  chargeId: string,
): string | null {
  if (discountOf(charges.find(({ id }) => id === chargeId) ?? null) === 0) return null;
  const given = changes.findLast(
    ({ undone, charges: pairs }) =>
      !undone &&
      pairs.some(
        ({ id, before, after }) => id === chargeId && discountOf(after) > discountOf(before),
      ),
  );
  const [, mark = ""] = copyPt.ledgerWithReason.split("{0}");
  const [start = ""] = mark.split("{1}");
  const at = given?.text.indexOf(start) ?? -1;
  return given && at >= 0 ? given.text.slice(at + start.length) : null;
}

/** A discount only this charge has, and why; one that nobody explained says so. */
export function OwnDiscount({ charge }: { charge: Charge }): ReactElement | null {
  const ledger = useLedger();
  const enrollment = enrollmentOf(charge, ledger.enrollments);
  const given = termOf({ charge, enrollment }, "discount") ?? 0;
  const agreed = termOf({ charge: { ...charge, own: {} }, enrollment }, "discount") ?? 0;
  if (given <= agreed) return null;
  const reason = discountReason(ledger, charge.id);
  return (
    <span className={styles.own}>
      {formatMessage(
        copyPt.ledgerOwnDiscount,
        money(given),
        reason
          ? formatMessage(copyPt.ledgerDiscountBecause, reason)
          : copyPt.ledgerDiscountUnexplained,
      )}
    </span>
  );
}

/** Asked for by what was just chosen: brought into sight, without taking what is being typed. */
export function ReasonAsked(props: {
  value: string;
  onChange: (reason: string) => void;
  label?: string;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div className={styles.enter} ref={box}>
      <ReasonField {...props} />
    </div>
  );
}

export function ReasonField({
  value,
  onChange,
  autoFocus = false,
  label = copyPt.reason,
  hint,
  optional = false,
}: {
  value: string;
  onChange: (reason: string) => void;
  autoFocus?: boolean;
  label?: string;
  hint?: string | undefined;
  /** Saves without it, so nothing asks for it. */
  optional?: boolean;
}): ReactElement {
  return (
    <Field hint={hint} label={label} wide>
      {(id) => (
        <Input
          autoComplete="off"
          autoFocus={autoFocus}
          id={id}
          maxLength={MAX}
          onChange={(event) => onChange(event.target.value)}
          {...(!optional && { placeholder: copyPt.ledgerReasonNeeded })}
          size="sm"
          value={value}
        />
      )}
    </Field>
  );
}
