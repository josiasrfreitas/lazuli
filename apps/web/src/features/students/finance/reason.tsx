import { useEffect, useRef, type ReactElement, type ReactNode } from "react";
import { Input } from "@lazuli/ui";
import {
  enrollmentOf,
  termOf,
  type Account,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { MAX_LEDGER_SENTENCE } from "@lazuli/validators";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Field } from "./inputs";
import type { Ledger } from "./use-ledger-saving";
import { formatBRLFromCents as money } from "~/lib/format";
import { useLedger } from "./store";
import styles from "./panel.module.css";

export type Deed = "cents" | "cancel" | "remove" | "undo";
const SHORT = 3;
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

/** For a reason saved whole beside it by `saidWhy`: the sentence is cut to what the history takes. */
export function withDiscountReason(text: string, reason: string): string {
  const sentence = withReason(text, reason);
  return sentence.length > MAX_LEDGER_SENTENCE
    ? `${sentence.slice(0, MAX_LEDGER_SENTENCE - 1)}…`
    : sentence;
}

/** The same reason, by itself, for the discount that the save gives. */
export function saidWhy(reason: string): { discountReason?: string } {
  const said = reason.trim();
  return said ? { discountReason: said } : {};
}

type Given = "own" | "forgiven";
/** What is agreed for the charge, or what its receipts let go: each one has its own reason. */
const discountOf = (charge: Charge | null, given: Given): number =>
  (given === "own" ? charge?.own.discount : charge?.settled?.forgiven) ?? 0;
/**
 * Why the discount this charge has now was given, or what somebody said when correcting it. Before
 * the reason had its own place it was only in the sentence of the history, which is then told whole:
 * taken apart, a name could be read as a reason.
 */
export function discountReason(
  { changes, charges }: Pick<Ledger, "changes" | "charges">,
  { chargeId, given }: { chargeId: string; given: Given },
): string | null {
  if (discountOf(charges.find(({ id }) => id === chargeId) ?? null, given) === 0) return null;
  const own = changes.flatMap(({ undone, charges: pairs, ...change }) => {
    const pair = undone ? undefined : pairs.find(({ id }) => id === chargeId);
    return pair ? [{ ...change, ...pair }] : [];
  });
  type Step = Pick<(typeof own)[number], "before" | "after">;
  const grew = ({ before, after }: Step, of: Given): boolean =>
    discountOf(after, of) > discountOf(before, of);
  const at = own.findLastIndex((change) => grew(change, given));
  const first = own[at];
  if (!first) return null;
  const other = given === "own" ? "forgiven" : "own";
  const said = own
    .slice(at)
    .findLast((change) => change.discountReason && (change === first || !grew(change, other)));
  if (said?.discountReason) return formatMessage(copyPt.ledgerDiscountBecause, said.discountReason);
  return isTitled(first.after, given)
    ? null
    : formatMessage(copyPt.ledgerDiscountRecorded, first.text);
}
const isTitled = (charge: Charge | null, given: Given): boolean =>
  given === "own"
    ? Boolean(charge?.discountTitle)
    : Boolean(charge?.receipts.some((row) => row.forgivenTitle));

export type Priced = Pick<Account, "charge" | "enrollment">;
/** More than what was agreed for all of the enrollment: a discount of this charge alone. */
export function hasOwnDiscount({ charge, enrollment }: Priced): boolean {
  const agreed = termOf({ charge: { ...charge, own: {} }, enrollment }, "discount") ?? 0;
  return (termOf({ charge, enrollment }, "discount") ?? 0) > agreed;
}

/** A discount only this charge has, with its name and why; one that nobody explained says so. */
export function OwnDiscount({ charge }: { charge: Charge }): ReactElement | null {
  const ledger = useLedger();
  const enrollment = enrollmentOf(charge, ledger.enrollments);
  const { discountTitle } = charge;
  if (!discountTitle && !hasOwnDiscount({ charge, enrollment })) return null;
  const given = termOf({ charge, enrollment }, "discount") ?? 0;
  const why = discountReason(ledger, { chargeId: charge.id, given: "own" });
  return (
    <span className={styles.own}>
      {discountTitle
        ? [formatMessage(copyPt.ledgerTitledDiscount, money(given), discountTitle), why]
            .filter(Boolean)
            .join(" ")
        : formatMessage(
            copyPt.ledgerOwnDiscount,
            money(given),
            why ?? copyPt.ledgerDiscountUnexplained,
          )}
    </span>
  );
}

/** Asked for by what was just chosen: brought into sight, without taking what is being typed. */
export function Asked({ children }: { children: ReactNode }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div className={styles.enter} ref={box}>
      {children}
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
