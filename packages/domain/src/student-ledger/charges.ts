import { daysBetween, lastOnTime } from "./dates.js";
import { termOf } from "./terms.js";
import type { Charge, ClassStay, LedgerEnrollment, LedgerFacts } from "./types.js";

const DAYS_PER_MONTH = 30;

export function byDate(rows: readonly Charge[]): Charge[] {
  return rows.toSorted((a, b) => a.due.localeCompare(b.due));
}
export function isPaid(charge: Charge): boolean {
  return charge.receipts.length > 0;
}
export function receivedOf(charge: Charge): number {
  return charge.receipts.reduce((sum, { cents }) => sum + cents, 0);
}
export function creditOf({ credits }: Pick<Charge, "credits">): number {
  return credits.reduce((sum, { cents }) => sum + cents, 0);
}
export function enrollmentOf(
  charge: Pick<Charge, "enrollmentId">,
  enrollments: readonly LedgerEnrollment[],
): LedgerEnrollment | undefined {
  return enrollments.find(({ id }) => id === charge.enrollmentId);
}

export function tuitionOf(rows: readonly Charge[], enrollmentId: string): Charge[] {
  return byDate(
    rows.filter(
      (row) => row.kind === "TUITION" && row.enrollmentId === enrollmentId && !row.canceled,
    ),
  );
}
export function openTuition(rows: readonly Charge[], enrollmentId: string): Charge[] {
  return tuitionOf(rows, enrollmentId).filter((row) => !isPaid(row));
}

export type Place = { at: number; of: number };
/**
 * "3 de 12" for every tuition, enrollment by enrollment. A cancelled installment keeps its number,
 * so ending an enrollment never renames the ones that were paid.
 */
export function placesOf(rows: readonly Charge[]): Map<string, Place> {
  const groups = new Map<string | null, string[]>();
  for (const { id, kind, enrollmentId } of byDate(rows)) {
    if (kind !== "TUITION") continue;
    const group = groups.get(enrollmentId);
    if (group) group.push(id);
    else groups.set(enrollmentId, [id]);
  }
  const places = new Map<string, Place>();
  for (const group of groups.values())
    for (const [index, id] of group.entries()) places.set(id, { at: index + 1, of: group.length });
  return places;
}

/** The agreed amount less the discount that never depends on the day, and less any credit. */
export function baseOf(charge: Charge, enrollment: LedgerEnrollment | undefined): number {
  const discount = termOf(charge, enrollment, "discount") ?? 0;
  return Math.max(0, charge.cents - discount - creditOf(charge));
}

/** More time was already the favour: the discount for paying on time does not come on top of it. */
function punctualityOf(charge: Charge, enrollment: LedgerEnrollment | undefined): number {
  return charge.extended ? 0 : (termOf(charge, enrollment, "punctuality") ?? 0);
}

/** What is still open of the charge itself after a payment that did not cover it. */
export function remainingOf(charge: Charge, enrollment: LedgerEnrollment | undefined): number {
  const last = charge.receipts.at(-1);
  if (!last || charge.canceled) return 0;
  const base = baseOf(charge, enrollment);
  const received = receivedOf(charge);
  const { settled } = charge;
  if (!settled) {
    const onTime = last.on <= lastOnTime(charge.due);
    const punctual = onTime ? punctualityOf(charge, enrollment) : 0;
    return Math.max(0, base - punctual - received);
  }
  const forPrincipal = received - settled.lateFee - settled.interest - settled.excess;
  return Math.max(0, base - settled.punctual - settled.forgiven - forPrincipal);
}
/** Paid only in part: something of the charge, or of its late fee and interest, is still owed. */
export function isPartial(charge: Charge, enrollment: LedgerEnrollment | undefined): boolean {
  if (!isPaid(charge) || charge.canceled) return false;
  return remainingOf(charge, enrollment) > 0 || (charge.settled?.pending ?? 0) > 0;
}

export type Expected = {
  base: number;
  punctual: number;
  lateFee: number;
  interest: number;
  days: number;
  late: boolean;
  total: number;
};
/**
 * What the agreement asks for when the money comes in on this day. Interest is simple, by the day,
 * over what is open of the charge; after a short payment it goes on from that day (decision 0027).
 */
export function expectedOn(
  charge: Charge,
  enrollment: LedgerEnrollment | undefined,
  on: string,
): Expected {
  const partial = isPartial(charge, enrollment);
  const base = partial ? remainingOf(charge, enrollment) : baseOf(charge, enrollment);
  const late = Boolean(on) && on > lastOnTime(charge.due);
  const paidOn = charge.receipts.at(-1)?.on ?? "";
  const { extended, settled } = charge;
  const start = extended?.from ?? charge.due;
  const since = partial && paidOn > start ? paidOn : start;
  const days = late ? Math.max(0, daysBetween(since, on)) : 0;
  const punctual = partial ? 0 : Math.min(base, punctualityOf(charge, enrollment));
  // The late fee is charged once: with the first money that comes in late.
  const charged = partial && (paidOn > lastOnTime(charge.due) || (settled?.lateFee ?? 0) > 0);
  const agreedFee = late && !charged ? (termOf(charge, enrollment, "lateFee") ?? 0) : 0;
  const pending = settled?.pending ?? 0;
  // After more time was given, what is kept from before is interest.
  const lateFee = agreedFee + (extended ? 0 : pending);
  const keptInterest = partial ? pending : (extended?.owed ?? 0);
  const kept = extended ? keptInterest : 0;
  const monthly = late ? (termOf(charge, enrollment, "interest") ?? 0) : 0;
  const whole = baseOf(charge, enrollment);
  const share = partial && whole > 0 ? base / whole : 1;
  const interest = Math.round((monthly * share * days) / DAYS_PER_MONTH) + kept;
  return {
    base,
    punctual,
    lateFee,
    interest,
    days,
    late,
    total: (late ? base : base - punctual) + lateFee + interest,
  };
}
export function monthlyInterest(interest: number, days: number): number {
  return days > 0 ? Math.round((interest * DAYS_PER_MONTH) / days) : interest;
}

/** More time to pay: what the delay cost so far stays owed, and nothing else runs until `due`. */
export function giveMoreTime(
  charge: Charge,
  enrollment: LedgerEnrollment | undefined,
  { due, today }: { due: string; today: string },
): Charge {
  const owed = expectedOn(charge, enrollment, today).interest;
  const extended = { on: today, owed, from: due };
  if (!isPartial(charge, enrollment) || !charge.settled) return { ...charge, due, extended };
  const settled = { ...charge.settled, pending: charge.settled.pending + owed };
  return { ...charge, due, extended, settled };
}

export type ChargeStatus = "paid" | "partial" | "late" | "open" | "canceled";
export function chargeStatus(
  charge: Charge,
  enrollment: LedgerEnrollment | undefined,
  today: string,
): ChargeStatus {
  if (charge.canceled) return "canceled";
  if (isPaid(charge)) return isPartial(charge, enrollment) ? "partial" : "paid";
  return lastOnTime(charge.due) < today ? "late" : "open";
}
export function owedToday(
  charge: Charge,
  enrollment: LedgerEnrollment | undefined,
  today: string,
): number {
  const status = chargeStatus(charge, enrollment, today);
  if (status === "paid" || status === "canceled") return 0;
  return expectedOn(charge, enrollment, today).total;
}

export type LedgerSummary = {
  late: number;
  lateCount: number;
  next: Charge | null;
  nextCents: number;
  /** Everything that came in during the year of `today`. */
  received: number;
  /** The charge that has been waiting the longest. */
  oldest: Charge | null;
};
export function ledgerSummary(ledger: LedgerFacts, today: string): LedgerSummary {
  const summary: LedgerSummary = {
    late: 0,
    lateCount: 0,
    next: null,
    nextCents: 0,
    received: 0,
    oldest: null,
  };
  const year = today.slice(0, today.indexOf("-") + 1);
  for (const charge of byDate(ledger.charges)) {
    for (const { on, cents } of charge.receipts) if (on.startsWith(year)) summary.received += cents;
    const enrollment = enrollmentOf(charge, ledger.enrollments);
    const status = chargeStatus(charge, enrollment, today);
    if (status === "paid" || status === "canceled") continue;
    summary.oldest ??= charge;
    const owed = expectedOn(charge, enrollment, today).total;
    if (status === "open") {
      if (!summary.next) {
        summary.next = charge;
        summary.nextCents = owed;
      }
    } else {
      summary.late += owed;
      summary.lateCount += 1;
    }
  }
  return summary;
}

export function classNow(
  { classes }: Pick<LedgerEnrollment, "classes">,
  today: string,
): ClassStay | null {
  const stays = classes.toSorted((a, b) => a.from.localeCompare(b.from));
  const begun = stays.filter(({ from }) => from <= today);
  return begun.findLast(({ to }) => to === null || to >= today) ?? begun.at(-1) ?? stays[0] ?? null;
}
/** The enrollment whose period covers the date; the newest wins when two do. */
export function suggestEnrollment(
  enrollments: readonly LedgerEnrollment[],
  date: string,
): LedgerEnrollment | null {
  return enrollments.findLast(({ start, end }) => date >= start && date <= end) ?? null;
}
