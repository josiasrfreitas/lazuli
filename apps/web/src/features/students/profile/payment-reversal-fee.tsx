import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { reversedCardFeeCents } from "@lazuli/domain";
import { formatBRLFromCents } from "~/lib/format";

type Options = RouterOutputs["finance"]["paymentReversalOptions"];
type Reversal = Options["reversals"][number];

/** The fee charged on the books goes back with them, in the same proportion. */
export function ReversedFee({
  options,
  kind,
  allocations,
}: {
  options: Options;
  kind: Reversal["kind"];
  allocations: { paymentAllocationId: string; amountCents: number }[];
}): ReactElement | null {
  const { cardFee } = options;
  if (!cardFee) return null;
  const books = new Set(
    options.allocations.filter((row) => row.kind === "MATERIAL").map((row) => row.id),
  );
  const returned = allocations
    .filter((row) => books.has(row.paymentAllocationId))
    .reduce((sum, row) => sum + row.amountCents, cardFee.reversedCents);
  const feeCents =
    reversedCardFeeCents({ ...cardFee, reversedCents: Math.min(returned, cardFee.booksCents) }) -
    reversedCardFeeCents(cardFee);
  if (feeCents === 0) return null;
  const total = allocations.reduce((sum, row) => sum + row.amountCents, feeCents);
  return (
    <span className="text-caption text-muted-foreground">
      {upcomingLabel({ bearer: cardFee.bearer, kind, feeCents, total })}
    </span>
  );
}

/** Only a refund hands money back; a cancellation undoes a receipt that never happened. */
function upcomingLabel(input: {
  bearer: "STUDENT" | "SCHOOL";
  kind: Reversal["kind"];
  feeCents: number;
  total: number;
}): string {
  if (input.bearer === "SCHOOL")
    return formatMessage(copyPt.formatFeeReversedSchool, formatBRLFromCents(input.feeCents));
  return formatMessage(
    input.kind === "REFUND" ? copyPt.formatFeeReversedStudent : copyPt.formatFeeCancelled,
    formatBRLFromCents(input.total),
  );
}

export function ReversalFeeRecord({
  row,
  bearer,
}: {
  row: Reversal;
  bearer: NonNullable<Options["cardFee"]>["bearer"] | undefined;
}): ReactElement | null {
  if (row.cardFeeCents === 0) return null;
  const fee = formatBRLFromCents(row.cardFeeCents);
  const total = formatBRLFromCents(row.amountCents + row.cardFeeCents);
  const template =
    row.kind === "REFUND" ? copyPt.formatFeeReturned : copyPt.formatFeeCancelledRecord;
  return (
    <p className="text-muted-foreground">
      {bearer === "STUDENT"
        ? formatMessage(template, total, fee)
        : formatMessage(copyPt.formatFeeRevertedWithIt, fee)}
    </p>
  );
}
