import type { ReactElement } from "react";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { SheetTotals } from "./sheet-state";
import { plural } from "./texts";
import styles from "./sheet.module.css";

type Extra = SheetTotals["extras"][number];
type Words = readonly [string, string];
const BOOKS: Words = [copyPt.ledgerOneBook, copyPt.formatBooks];
const FEES: Words = [copyPt.enrollmentFee, copyPt.ledgerManyFees];
const LOOSE: Words = [copyPt.ledgerOneLoose, copyPt.ledgerManyLoose];

/** Several of the same are one line; the ones still without an amount say so. */
function lineOf(some: readonly Extra[], label: string): [string, string][] {
  const open = some.filter((row) => row.open).length;
  if (some.length === 0) return [];
  if (open === some.length) return [[label, copyPt.ledgerNoAmount]];
  const cents = some.reduce((all, row) => all + row.cents, 0);
  return [[open > 0 ? formatMessage(copyPt.ledgerSomeNoAmount, label, open) : label, money(cents)]];
}

/** Each loose charge by the name typed in it, and the ones without a name together. */
function looseLines(some: readonly Extra[]): [string, string][] {
  const named = new Map<string, Extra[]>();
  for (const row of some) {
    const name = row.name.trim();
    named.set(name, [...(named.get(name) ?? []), row]);
  }
  const unnamed = named.get("") ?? [];
  named.delete("");
  return [
    ...[...named].flatMap(([name, same]) =>
      lineOf(same, same.length > 1 ? `${name}, ${same.length}` : name),
    ),
    ...lineOf(unnamed, plural(unnamed.length, LOOSE)),
  ];
}

/** What the enrollment adds up to, one line for each part of it. */
export function linesOf({
  count,
  tuition,
  extras,
  received,
  free,
  byTotal,
}: SheetTotals): [string, string][] {
  const of = (kind: Extra["kind"]): Extra[] => extras.filter((row) => row.kind === kind);
  const [books, fees] = [of("MATERIAL"), of("ENROLLMENT_FEE")];
  const book = books.length === 1 ? books[0]!.name.trim() : "";
  const label = free
    ? copyPt.fullScholarship
    : plural(
        count,
        byTotal
          ? [copyPt.blocksInstallment, copyPt.formatInstallments]
          : [copyPt.ledgerTuitionOne, copyPt.formatTuitionCount],
      );
  return [
    [label, money(tuition)],
    ...lineOf(books, book || plural(books.length, BOOKS)),
    ...lineOf(fees, plural(fees.length, FEES)),
    ...looseLines(of("OTHER")),
    ...(received > 0
      ? [[copyPt.ledgerAlreadyReceived, money(received)] satisfies [string, string]]
      : []),
  ];
}

export function Total({
  totals,
  before,
}: {
  totals: SheetTotals;
  before: SheetTotals | null;
}): ReactElement {
  const partial = totals.extras.some(({ open }) => open);
  return (
    <div aria-live="polite" className={styles.total}>
      <dl>
        {linesOf(totals).map(([label, value], index) => (
          <div key={index}>
            <dt title={label}>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>
        <span>{partial ? copyPt.ledgerTotalSoFar : copyPt.ledgerEnrollmentTotal}</span>
        <strong key={totals.total}>{money(totals.total)}</strong>
        {totals.onTime === totals.total ? null : (
          <small>{formatMessage(copyPt.ledgerAlwaysOnTime, money(totals.onTime))}</small>
        )}
        {before && before.total !== totals.total ? (
          <small>{formatMessage(copyPt.ledgerBefore, money(before.total))}</small>
        ) : null}
      </p>
    </div>
  );
}
