import { balanceOf, creditSource, sumOf, type Account } from "./account.js";
import { creditOf, expectedOn, takesMoney } from "./charges.js";

export type StatementRow = {
  kind:
    | "agreed"
    | "discount"
    | "credit"
    | "received"
    | "returned"
    | "punctual"
    | "lateFee"
    | "interest"
    | "forgiven"
    | "canceled";
  /** Negative takes from what is owed. */
  cents: number;
  on?: string;
  receiptId?: string;
};

/**
 * Everything that makes up what a charge owes today, in the order people do the sum: its price, the
 * money that came in and went back, and only then what the delay cost. The rows add up to `left`.
 */
export function statementOf(
  account: Account,
  today: string,
): { rows: StatementRow[]; left: number } {
  const { charge, history } = account;
  const books = balanceOf(account);
  let left = Math.max(0, books);
  let suggestedFee = 0;
  if (charge.canceled) left = 0;
  else if (takesMoney(account)) ({ total: left, suggestedFee } = expectedOn(account, today));
  // What is not on the books yet: interest since the last fact, or a discount still to be earned.
  const coming = charge.canceled ? 0 : left - books;
  const credits = new Set(charge.credits.map(({ from }) => creditSource(from)));
  const isOwn = ({ sourceId, amountCents }: { sourceId?: string; amountCents: number }): boolean =>
    amountCents > 0 && !credits.has(sourceId ?? "");
  const money = [
    ...history.payments.filter((row) => isOwn(row)).map((row) => ({ ...row, back: false })),
    ...history.refunds.filter((row) => isOwn(row)).map((row) => ({ ...row, back: true })),
  ].toSorted(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      (left.recordedAt ?? "").localeCompare(right.recordedAt ?? ""),
  );
  const punctual = sumOf(history.principalAdjustments.filter(({ mark }) => mark === "punctuality"));
  const fees =
    sumOf(history.chargeAdjustments) + sumOf(history.postedInterest) + Math.max(0, coming);
  const lateFee = Math.min(
    Math.max(0, fees),
    sumOf(history.chargeAdjustments.filter(({ mark }) => mark === "lateFee")) + suggestedFee,
  );
  const known: StatementRow[] = [
    { kind: "discount", cents: history.nominalCents - charge.cents },
    { kind: "punctual", cents: punctual + Math.min(0, coming) },
    { kind: "credit", cents: -creditOf(charge) },
    ...money.map(({ date: on, amountCents, sourceId, back }): StatementRow => ({
      kind: back ? "returned" : "received",
      cents: back ? amountCents : -amountCents,
      on,
      ...(sourceId && { receiptId: sourceId }),
    })),
    { kind: "lateFee", cents: lateFee },
    { kind: "interest", cents: fees - lateFee },
    { kind: "forgiven", cents: sumOf(history.principalAdjustments) - punctual },
    { kind: "canceled", cents: charge.canceled ? -books : 0 },
  ];
  return {
    rows: [{ kind: "agreed", cents: charge.cents }, ...known.filter(({ cents }) => cents !== 0)],
    left,
  };
}
