import { sameFacts } from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { chargeTitle, type Facts, type Settled } from "./student-ledger-facts.js";

/** Where money above a charge goes: another charge, its enrollment, or nowhere yet. */
export type Target = { kind: "charge" | "enrollment" | "none"; id: string; cents: number };

const NOTHING: Settled = {
  punctual: 0,
  lateFee: 0,
  interest: 0,
  forgiven: 0,
  excess: 0,
  pending: 0,
};
export const settledOrNothing = (charge: LedgerCharge | null): Settled =>
  charge?.settled ?? { ...NOTHING, pending: charge?.extended?.owed ?? 0 };

function assertCredits({ charges, enrollments }: Facts): void {
  const known = new Map(charges.map((row) => [row.id, row]));
  const given = new Map<string, number>();
  for (const { credits } of [...charges, ...enrollments])
    for (const { from, cents } of credits) given.set(from, (given.get(from) ?? 0) + cents);
  for (const [from, cents] of given) {
    const charge = known.get(from);
    if (!charge) throw badRequest("Um crédito vem de uma cobrança que não existe mais.");
    if (cents > (charge.settled?.excess ?? 0))
      throw badRequest(
        `${chargeTitle(charge)}: o crédito dado a outras cobranças é maior que o valor recebido a mais.`,
      );
  }
}

/** The preview as it was sent, refused when a credit has no money behind it. */
export function wantedFunding(facts: Facts): Map<string, Target[]> {
  assertCredits(facts);
  return fundingOf(facts);
}

/** Every destination of what each charge received above what was due. */
export function fundingOf({ charges, enrollments }: Facts): Map<string, Target[]> {
  const funding = new Map<string, Target[]>();
  const add = (from: string, target: Target): void => {
    funding.set(from, [...(funding.get(from) ?? []), target]);
  };
  for (const { id, credits } of charges)
    for (const { from, cents } of credits) add(from, { kind: "charge", id, cents });
  for (const { id, credits } of enrollments)
    for (const { from, cents } of credits) add(from, { kind: "enrollment", id, cents });
  for (const charge of charges) {
    const given = (funding.get(charge.id) ?? []).reduce((sum, { cents }) => sum + cents, 0);
    const left = (charge.settled?.excess ?? 0) - given;
    if (left > 0) add(charge.id, { kind: "none", id: charge.id, cents: left });
  }
  return funding;
}

const targetKey = ({ kind, id }: Target): string => `${kind}:${id}`;
/** What is still to be sent; null when something already sent has to come back. */
export function missingTargets(wanted: Target[], sent: Target[]): Target[] | null {
  const left = new Map<string, Target>();
  for (const row of wanted) {
    const key = targetKey(row);
    left.set(key, { ...row, cents: row.cents + (left.get(key)?.cents ?? 0) });
  }
  for (const row of sent) {
    const target = left.get(targetKey(row));
    if (!target || target.cents < row.cents) return null;
    left.set(targetKey(row), { ...target, cents: target.cents - row.cents });
  }
  return [...left.values()].filter(({ cents }) => cents > 0);
}

type Receipts = LedgerCharge["receipts"];
const sameReceipt = (left: Receipts[number], right: Receipts[number] | undefined): boolean =>
  right !== undefined &&
  left.id === right.id &&
  left.on === right.on &&
  left.cents === right.cents &&
  left.method === right.method &&
  left.forgivenTitle === right.forgivenTitle;

/** The receipts on record that are gone or say something else in the end. */
export const changedReceipts = (before: Receipts, after: Receipts): string[] =>
  before
    .filter(
      (row) =>
        !sameReceipt(
          row,
          after.find(({ id }) => id === row.id),
        ),
    )
    .map(({ id }) => id);

/** How many of the receipts on record can stay as they are, the oldest ones first. */
export function keptReceipts(...[before, after, order]: [Receipts, Receipts, "BY_DATE"?]): number {
  const known = new Set(before.map(({ id }) => id));
  const fresh = after.filter(({ id }) => !known.has(id));
  const first = before.findIndex(
    (row) =>
      // One entered now but received earlier comes before it.
      (order === "BY_DATE" && fresh.some(({ on }) => on < row.on)) ||
      !sameReceipt(
        row,
        after.find(({ id }) => id === row.id),
      ),
  );
  return first === -1 ? before.length : first;
}

const owedIn = (extended: LedgerCharge["extended"] | undefined): number => extended?.owed ?? 0;
/** Giving more time to a charge, or taking it back, already changes what it still owes. */
export function withExtension(now: LedgerCharge, wanted: LedgerCharge | null): LedgerCharge {
  const extended = wanted?.extended;
  // What was pending is forgiven with the rest, so the receipts have nothing left to answer for.
  if (now.settled && extended?.forgiven && !sameFacts(now.extended, extended))
    return { ...now, settled: { ...now.settled, pending: extended.owed } };
  const change = owedIn(extended) - owedIn(now.extended);
  if (!now.settled || change === 0) return now;
  return {
    ...now,
    settled: { ...now.settled, pending: Math.max(0, now.settled.pending + change) },
  };
}

/** What the new receipts have to add for the charge to end as it was previewed. */
export type Posting = {
  punctual: number;
  forgiven: number;
  /** Late fee and interest charged; negative takes back what was still owed of them. */
  charges: number;
  /** The part of them known to be a late fee. */
  lateFee: number;
  targets: Target[];
};
export function postingOf(
  sides: { now: LedgerCharge; wanted: LedgerCharge },
  targets: { sent: Target[]; wanted: Target[] },
): Posting | null {
  const now = settledOrNothing(sides.now);
  const wanted = settledOrNothing(sides.wanted);
  const missing = missingTargets(targets.wanted, targets.sent);
  const punctual = wanted.punctual - now.punctual;
  const forgiven = wanted.forgiven - now.forgiven;
  const paid = wanted.lateFee + wanted.interest - now.lateFee - now.interest;
  if (!missing || punctual < 0 || forgiven < 0 || paid < 0) return null;
  const charges = paid + wanted.pending - now.pending;
  // What was pending is paid first and was already recorded, so only the rest is a new late fee.
  const lateFee = Math.min(
    Math.max(0, charges),
    Math.max(0, wanted.lateFee - now.lateFee - now.pending),
  );
  return { punctual, forgiven, charges, lateFee, targets: missing };
}

export const nothingToPost = (posting: Posting): boolean =>
  posting.punctual === 0 &&
  posting.forgiven === 0 &&
  posting.charges === 0 &&
  posting.targets.length === 0;

export type ReceiptPosting = {
  receipt: Receipts[number];
  /** The part that stays on the charge. */
  own: number;
  punctual: number;
  forgiven: number;
  lateFee: number;
  interest: number;
  waived: number;
  targets: Target[];
};

/** Takes money from the newest receipt back, which is the one that went beyond the charge. */
function shareTargets(receipts: Receipts, targets: Target[]): Target[][] {
  const left = targets.map((row) => ({ ...row }));
  return receipts
    .toReversed()
    .map((receipt) => {
      let room = receipt.cents;
      const taken: Target[] = [];
      for (const target of left) {
        const cents = Math.min(room, target.cents);
        if (cents > 0) taken.push({ ...target, cents });
        target.cents -= cents;
        room -= cents;
      }
      return taken;
    })
    .toReversed();
}

/** Late fee and interest go to the first receipts that can pay them; the rest to the last one. */
export function shareAmong(receipts: Receipts, posting: Posting): ReceiptPosting[] {
  const targets = shareTargets(receipts, posting.targets);
  const forgivenTitle = receipts.findLast((row) => row.forgivenTitle)?.forgivenTitle;
  let charges = Math.max(0, posting.charges);
  let { lateFee } = posting;
  return receipts.map((row, index) => {
    const last = index === receipts.length - 1;
    // The last one carries what is forgiven, and so its title.
    const receipt = last ? { ...row, forgivenTitle } : row;
    const sent = targets[index]!;
    const own = receipt.cents - sent.reduce((sum, { cents }) => sum + cents, 0);
    const here = last ? charges : Math.min(charges, own);
    const fee = Math.min(lateFee, here);
    charges -= here;
    lateFee -= fee;
    return {
      receipt,
      own,
      targets: sent,
      lateFee: fee,
      interest: here - fee,
      punctual: last ? posting.punctual : 0,
      forgiven: last ? posting.forgiven : 0,
      waived: last ? Math.max(0, -posting.charges) : 0,
    };
  });
}

export type LedgerState = Pick<
  StudentLedger,
  "studentId" | "enrollments" | "charges" | "details" | "changes"
>;
