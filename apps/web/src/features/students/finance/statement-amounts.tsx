import { Fragment, type ReactElement, type ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@lazuli/ui";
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
  forgiven: copyPt.ledgerOneOffShort,
  lateFee: copyPt.payLateFee.toLowerCase(),
  interest: copyPt.interestCharges.toLowerCase(),
};
const signed = (cents: number): string =>
  `${cents < 0 ? "−" : "+"}${money(Math.abs(cents)).replace(/^R\$\s*/u, "")}`;

type Facts = { account: Account; today: string };
type Part = { kind: Kind; cents: number; label: string; short: string };
/** All that sets what the charge comes to apart from its price, as its panel adds it up. */
function partsOf({ account, today, ended }: Facts & { ended: boolean }): Part[] {
  if (account.charge.canceled) return [];
  // What the end of the enrollment let go is no discount that somebody gave.
  const letGo = ended && (account.charge.settled?.forgiven ?? 0) > 0;
  const { rows } = statementOf(account, today);
  return KINDS.flatMap((kind): Part[] => {
    const cents = rows.reduce((sum, row) => (row.kind === kind ? sum + row.cents : sum), 0);
    if (cents === 0) return [];
    if (kind !== "forgiven") return [{ kind, cents, label: ROW_LABEL[kind], short: SHORT[kind] }];
    return letGo
      ? [{ kind, cents, label: ROW_LABEL[kind], short: copyPt.ledgerLetGoShort }]
      : [{ kind, cents, label: copyPt.ledgerOneOffDiscount, short: SHORT[kind] }];
  });
}

function Sum({ price, parts }: { price: number; parts: readonly Part[] }): ReactElement {
  const net = parts.reduce((sum, { cents }) => sum + cents, 0);
  return (
    <span className={styles.sum}>
      <span>{copyPt.amount}</span>
      <span>{money(price)}</span>
      {parts.map(({ kind, cents, label }) => (
        <Fragment key={kind}>
          <span>{label}</span>
          <span>{signed(cents)}</span>
        </Fragment>
      ))}
      <strong>{copyPt.total}</strong>
      <strong>{money(price + net)}</strong>
    </span>
  );
}

const said = (parts: readonly Part[]): string =>
  parts.map(({ label, cents }) => `${label} ${signed(cents)}`).join(", ");

/** With the panel closed there is room to write each part out, and why somebody gave a discount. */
function InFull({
  parts,
  reason,
}: {
  parts: readonly Part[];
  reason: string | null;
}): ReactElement {
  return (
    <span className={styles.parts}>
      <span aria-hidden="true">
        {parts.map(({ kind, cents, label }) => (
          <span key={kind}>
            {signed(cents)} <small>{label.toLowerCase()}</small>
          </span>
        ))}
      </span>
      <span className="sr-only">{said(parts)}</span>
      {reason ? (
        <small className={styles.reason} title={reason}>
          {reason}
        </small>
      ) : null}
    </span>
  );
}

type DifferenceProps = Facts & { ended: boolean; roomy: boolean; reason: string | null };
/**
 * Between the price and what it comes to: how much one is apart from the other, and why. In little
 * room the whole sum opens over it; it is also in the panel, for whoever has no pointer.
 */
export function Difference({ roomy, reason, ...facts }: DifferenceProps): ReactNode {
  const parts = partsOf(facts);
  const net = parts.reduce((sum, { cents }) => sum + cents, 0);
  if (roomy && parts.length > 0) return <InFull parts={parts} reason={reason} />;
  if (net === 0) return null;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={styles.difference} />}>
        <span aria-hidden="true">
          {signed(net)} <small>{parts.map(({ short }) => short).join(" + ")}</small>
        </span>
        <span className="sr-only">{said(parts)}</span>
      </TooltipTrigger>
      <TooltipContent>
        <Sum parts={parts} price={facts.account.charge.cents} />
      </TooltipContent>
    </Tooltip>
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
