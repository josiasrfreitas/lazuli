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

type Kind = "discount" | "punctual" | "credit" | "lateFee" | "interest" | "forgiven";
/** What comes off the price, and what the delay added to it. */
const SIDES = {
  less: ["discount", "punctual", "credit"],
  more: ["lateFee", "interest", "forgiven"],
  lateFee: ["lateFee"],
  interest: ["interest", "forgiven"],
} as const satisfies Record<string, readonly Kind[]>;
type Side = keyof typeof SIDES;
/** Which discount it is, in the column that already says it is one. */
const SHORT: Partial<Record<Kind, string>> = {
  punctual: copyPt.upToDate2,
  discount: copyPt.ledgerFixedShort,
  credit: copyPt.ledgerCreditShort,
};
const signed = (cents: number): string =>
  `${cents < 0 ? "−" : "+"}${money(Math.abs(cents)).replace(/^R\$\s*/u, "")}`;

type Difference = { cents: number; words: string; short: string };
/** What the charge costs apart from its price, by the same sum that its panel shows. */
function differenceOf({ account, today }: Facts, side: Side): Difference | null {
  if (account.charge.canceled) return null;
  const own = statementOf(account, today).rows.flatMap(({ kind, cents }) => {
    const known = SIDES[side].find((name) => name === kind);
    return known && cents !== 0 ? [{ kind: known, cents }] : [];
  });
  const cents = own.reduce((sum, row) => sum + row.cents, 0);
  // What was let go is part of how it ended, and is told there.
  if (side === "less" ? cents >= 0 : cents <= 0) return null;
  return {
    cents,
    words: own.map((row) => `${ROW_LABEL[row.kind]} ${signed(row.cents)}`).join(", "),
    short: own.flatMap(({ kind }) => SHORT[kind] ?? []).join(" + "),
  };
}

type Facts = { account: Account; today: string };
/** One difference, which says what it is made of to who asks. */
function Signed({ cents, words }: Difference): ReactElement {
  return (
    <span data-less={cents < 0 || undefined} title={words}>
      <span aria-hidden="true">{signed(cents)}</span>
      <span className="sr-only">{words}</span>
    </span>
  );
}

/** Beside the price, in the same line: in green what comes off it, then what the delay added. */
export function BesidePrice(facts: Facts): ReactElement {
  const less = differenceOf(facts, "less");
  const more = differenceOf(facts, "more");
  return (
    <span className={styles.differences}>
      {less ? <Signed {...less} /> : null}
      {more ? <Signed {...more} /> : null}
    </span>
  );
}

/** The same, with a column for each. */
export function Apart({ side, ...facts }: Facts & { side: Exclude<Side, "more"> }): ReactNode {
  const row = differenceOf(facts, side);
  return row ? (
    <span className={styles.apart}>
      <Signed {...row} />
      {row.short ? <small aria-hidden="true">{row.short}</small> : null}
    </span>
  ) : null;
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
