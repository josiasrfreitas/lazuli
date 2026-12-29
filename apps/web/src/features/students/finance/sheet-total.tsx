import {
  receivedOf,
  termOf,
  type Charge,
  type LedgerEnrollment,
} from "@lazuli/domain/student-ledger";
import type { ReactElement } from "react";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { SheetTotals } from "./sheet-totals";
import { plural } from "./texts";
import panel from "./panel.module.css";
import styles from "./sheet.module.css";

type Summary = Omit<SheetTotals, "missing"> & { missing?: number };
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
export function linesOf({ count, tuition, extras, free, byTotal }: Summary): [string, string][] {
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
  ];
}

/** Recorded installments retain their own terms, even after the contract changes. */
export function RecordedTotal({
  enrollment,
  rows,
  free,
}: {
  enrollment: LedgerEnrollment;
  rows: readonly Charge[];
  free: boolean;
}): ReactElement {
  const totals: Summary = {
    count: 0,
    tuition: 0,
    extras: [],
    received: 0,
    onTime: 0,
    total: 0,
    byTotal: enrollment.byTotal === true,
    free: false,
  };
  for (const charge of rows) {
    if (charge.canceled) continue;
    const source = { charge, enrollment };
    const cents = Math.max(0, charge.cents - (termOf(source, "discount") ?? 0));
    totals.total += cents;
    totals.onTime += Math.max(0, cents - (termOf(source, "punctuality") ?? 0));
    totals.received += receivedOf(charge);
    if (charge.kind === "TUITION") {
      totals.count++;
      totals.tuition += cents;
    } else {
      const { id, kind, description: name } = charge;
      totals.extras.push({ id, kind, name, cents, open: false });
    }
  }
  // As in the sheet: whoever still pays some installments sees them counted, not a scholarship.
  totals.free = free && totals.count === 0;
  return (
    <>
      <Lines className={panel.lines} totals={totals} />
      <Sum before={null} className={panel.sum} totals={totals} />
    </>
  );
}

export function Total(props: { totals: SheetTotals; before: SheetTotals | null }): ReactElement {
  return (
    <div aria-live="polite" className={styles.total}>
      <Lines totals={props.totals} />
      <Sum {...props} />
    </div>
  );
}

function Lines({
  totals,
  className,
}: {
  totals: Summary;
  className?: string | undefined;
}): ReactElement {
  return (
    <dl className={className}>
      {linesOf(totals).map(([label, value], index) => (
        <div key={index}>
          <dt title={label}>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What was received comes after the sum: it is not one of its parts. */
function Sum({
  totals,
  before,
  className,
}: {
  totals: Summary;
  before: SheetTotals | null;
  className?: string | undefined;
}): ReactElement {
  const partial = totals.extras.some(({ open }) => open);
  return (
    <p className={className}>
      <span>{partial ? copyPt.ledgerTotalSoFar : copyPt.ledgerEnrollmentTotal}</span>
      <strong key={totals.total}>{money(totals.total)}</strong>
      {totals.onTime === totals.total ? null : (
        <small>{formatMessage(copyPt.ledgerAlwaysOnTime, money(totals.onTime))}</small>
      )}
      {before && before.total !== totals.total ? (
        <small>{formatMessage(copyPt.ledgerBefore, money(before.total))}</small>
      ) : null}
      {totals.received > 0 ? (
        <small data-received>
          {copyPt.ledgerAlreadyReceived} {money(totals.received)}
        </small>
      ) : null}
    </p>
  );
}
