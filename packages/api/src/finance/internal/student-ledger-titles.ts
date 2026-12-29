import { termOf } from "@lazuli/domain/student-ledger";
import type { LedgerCharge } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { chargeTitle, type Facts } from "./student-ledger-facts.js";

type Priced = { charge: LedgerCharge; facts: Facts };

function discountIn({ charge, facts }: Priced): { given: number; agreed: number } {
  const enrollment = facts.enrollments.find(({ id }) => id === charge.enrollmentId);
  return {
    given: termOf({ charge, enrollment }, "discount") ?? 0,
    agreed: termOf({ charge: { ...charge, own: {} }, enrollment }, "discount") ?? 0,
  };
}

/** More is let go of this charge alone than before, or its discount lost the name it had. */
function lacksOwnTitle(before: Priced | null, after: Priced): boolean {
  if (!after.charge.own.discount || after.charge.discountTitle) return false;
  const { given, agreed } = discountIn(after);
  if (given <= agreed) return false;
  if (before?.charge.discountTitle) return true;
  return given > (before ? discountIn(before).given : agreed);
}

/** The same for what a receipt that is new or was corrected leaves missing and nobody will ask. */
function lacksReceiptTitle(before: LedgerCharge | null, after: LedgerCharge): boolean {
  const forgiven = after.settled?.forgiven ?? 0;
  if (forgiven === 0) return false;
  const known = new Map(before?.receipts.map((row) => [row.id, row]));
  const lost = after.receipts.some(
    ({ id, forgivenTitle }) => !forgivenTitle && known.get(id)?.forgivenTitle,
  );
  if (lost) return true;
  const entered = after.receipts.filter((row) => {
    const was = known.get(row.id);
    return !was || was.cents !== row.cents || was.on !== row.on;
  });
  return (
    entered.length > 0 &&
    forgiven > (before?.settled?.forgiven ?? 0) &&
    entered.every(({ forgivenTitle }) => !forgivenTitle)
  );
}

/**
 * Every one-off discount given from now on has a title. The ones on record without it stay as they
 * are while they do not grow; what the end of an enrollment lets go is no discount.
 */
export function assertTitled(before: Facts, after: Facts): void {
  const known = new Map(before.charges.map((row) => [row.id, row]));
  for (const charge of after.charges) {
    const was = known.get(charge.id) ?? null;
    const priced = was && { charge: was, facts: before };
    if (lacksOwnTitle(priced, { charge, facts: after }) || lacksReceiptTitle(was, charge))
      throw badRequest(
        `${chargeTitle(charge)}: escreva um título para o desconto avulso. Se o campo não aparece, atualize a página.`,
      );
  }
}
