import { accountOf, expectedOn } from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { conflict } from "../../trpc/errors.js";
import { chargeTitle, type Facts } from "./student-ledger-facts.js";
import { settledOrNothing } from "./student-ledger-funding.js";
import { moneyBRL } from "./shared.js";

/** The one receipt this save adds after the ones on record, when that is all it does to them. */
function added(now: LedgerCharge, wanted: LedgerCharge): LedgerCharge["receipts"][number] | null {
  const receipt = wanted.receipts.at(-1);
  if (!receipt || wanted.receipts.length !== now.receipts.length + 1) return null;
  const kept = now.receipts.every(({ id }) => id !== receipt.id);
  return kept && now.receipts.every(({ on }) => on <= receipt.on) ? receipt : null;
}

/**
 * Late fee and interest a short payment leaves open become a debt nobody typed. They are worked
 * out here by the function that made the preview, and refused when a cent is different.
 */
export function assertStillOwed(
  ledger: Facts & Pick<StudentLedger, "timelines">,
  wanted: Facts,
): void {
  const known = new Set(ledger.enrollments.map(({ id }) => id));
  // One already paid can be of an enrollment that only this save brings.
  const enrollments = [
    ...ledger.enrollments,
    ...wanted.enrollments.filter(({ id }) => !known.has(id)),
  ];
  for (const charge of wanted.charges) {
    // One entered already paid owed what it would without the money.
    const now = ledger.charges.find(({ id }) => id === charge.id) ?? {
      ...charge,
      receipts: [],
      settled: null,
    };
    const receipt = added(now, charge);
    if (!receipt || !charge.settled?.pending) continue;
    const before = settledOrNothing(now);
    const { lateFee, interest, pending } = charge.settled;
    const sent = lateFee + interest + pending - before.lateFee - before.interest;
    const expected = expectedOn(accountOf({ ...ledger, enrollments }, now), receipt.on);
    const owed = expected.lateFee + expected.interest;
    if (sent !== owed)
      throw conflict(
        `Nada foi salvo: a conta do sistema ficou diferente da prévia. ${chargeTitle(now)}: multa e juros ${moneyBRL(sent)} na prévia e ${moneyBRL(owed)} no sistema.`,
      );
  }
}
