import type { ReactElement, ReactNode } from "react";
import {
  chargeStatus,
  expectedOn,
  owedToday,
  receivedOf,
  statementOf,
  type Account,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { forgivenTitle } from "./discount-title";
import { hasOwnDiscount } from "./reason";
import { ROW_LABEL } from "./texts";
import styles from "./statement.module.css";

/** A value that is only proposed is written in pencil until someone saves it. */
export function Ink({ pencil, children }: { pencil: boolean; children: ReactNode }): ReactElement {
  return (
    <span className={styles.ink} data-pencil={pencil || undefined}>
      {children}
    </span>
  );
}

const KINDS = ["discount", "punctual", "credit", "forgiven", "lateFee", "interest"] as const;
type Kind = (typeof KINDS)[number];
/** In the line, one word for each; its whole name is in the sum. */
const SHORT: Record<Kind, string> = {
  discount: copyPt.ledgerFixedShort,
  punctual: copyPt.upToDate2,
  credit: copyPt.ledgerCreditShort,
  forgiven: copyPt.ledgerLetGoShort,
  lateFee: copyPt.payLateFee.toLowerCase(),
  interest: copyPt.interestCharges.toLowerCase(),
};
const signed = (cents: number): string =>
  `${cents < 0 ? "−" : "+"}${money(Math.abs(cents)).replace(/^R\$\s*/u, "")}`;

type Facts = { account: Account; today: string };
type Part = { kind: Kind; cents: number; label: string; short: string; isTitle?: true };
type Name = Pick<Part, "label" | "short" | "isTitle">;
const ONE_OFF: Name = { label: copyPt.ledgerOneOffDiscount, short: copyPt.ledgerOneOffShort };
/** A discount goes by the name staff gave it; one from before titles keeps the usual words. */
function nameOf(kind: Kind, { account, ended }: Pick<Facts, "account"> & { ended: boolean }): Name {
  const { charge } = account;
  const usual = { label: ROW_LABEL[kind], short: SHORT[kind] };
  if (kind !== "forgiven" && kind !== "discount") return usual;
  const title = kind === "forgiven" ? forgivenTitle(charge) : charge.discountTitle;
  if (title) return { label: title, short: title, isTitle: true };
  if (kind === "discount") return hasOwnDiscount(account) ? ONE_OFF : usual;
  // What the end of the enrollment let go is no discount that somebody gave.
  return ended ? usual : ONE_OFF;
}
/** All that sets what the charge comes to apart from its price, as its panel adds it up. */
function partsOf({ account, today, ended }: Facts & { ended: boolean }): Part[] {
  if (account.charge.canceled) return [];
  const { rows } = statementOf(account, today);
  return KINDS.flatMap((kind): Part[] => {
    const cents = rows.reduce((sum, row) => (row.kind === kind ? sum + row.cents : sum), 0);
    return cents === 0 ? [] : [{ kind, cents, ...nameOf(kind, { account, ended }) }];
  });
}

type DifferenceProps = Facts & { ended: boolean; roomy: boolean };
/**
 * Between the price and what it comes to: each thing that sets one apart from the other, by name.
 * They are never netted, so none hides another. With the panel closed the names are written out.
 */
export function Difference({ roomy, ...facts }: DifferenceProps): ReactNode {
  const parts = partsOf(facts);
  if (parts.length === 0) return null;
  return (
    <span className={styles.parts}>
      <span aria-hidden="true">
        {parts.map(({ kind, cents, label, short, isTitle }) => (
          <span key={kind}>
            {signed(cents)}{" "}
            <small data-titled={isTitle || undefined}>
              {roomy && !isTitle ? label.toLowerCase() : short}
            </small>
          </span>
        ))}
      </span>
      <span className="sr-only">
        {parts.map(({ label, cents }) => `${label} ${signed(cents)}`).join(", ")}
      </span>
    </span>
  );
}

/** What the charge comes to: what came in or, before that, what it takes to pay it today. */
export function Total({ account, today, pencil }: Facts & { pencil: boolean }): ReactNode {
  const { charge } = account;
  const last = charge.receipts.findLast(({ cents }) => cents > 0);
  if (last)
    return (
      <Ink pencil={pencil}>
        {money(receivedOf(charge))}{" "}
        <small className={styles.whole}>{formatMessage(copyPt.formatIn2, date(last.on))}</small>
      </Ink>
    );
  const status = chargeStatus(account, today);
  if (status !== "late" && status !== "open") return null;
  return (
    <Ink pencil={pencil}>
      <span className={styles.due}>{money(owedToday(account, today))}</span>{" "}
      <small className={styles.whole}>{whenOf({ account, today }, status)}</small>
    </Ink>
  );
}

/** The day that the amount is good for. */
function whenOf({ account, today }: Facts, status: "late" | "open"): string {
  if (status === "late") return copyPt.analyticsToday;
  return expectedOn(account, today).punctual > 0 ? copyPt.upToDate2 : "";
}
