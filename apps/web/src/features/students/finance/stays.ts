import type { Kept, KeptWhy } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { plural } from "./texts";

const WHY: Record<KeptWhy, readonly [one: string, many: string]> = {
  paid: [copyPt.ledgerKeptPaidOne, copyPt.ledgerKeptPaidMany],
  partial: [copyPt.ledgerKeptPartialOne, copyPt.ledgerKeptPartialMany],
  agreed: [copyPt.ledgerKeptAgreed, copyPt.ledgerKeptAgreed],
  canceled: [copyPt.ledgerCanceledSmall, copyPt.ledgerKeptCanceledMany],
  nothing: [copyPt.ledgerKeptNothing, copyPt.ledgerKeptNothing],
};
const STAYS = {
  date: [copyPt.ledgerStaysDateOne, copyPt.ledgerStaysDateMany],
  cents: [copyPt.ledgerStaysCentsOne, copyPt.ledgerStaysCentsMany],
  same: [copyPt.ledgerStaysSameOne, copyPt.ledgerStaysSameMany],
} as const;

/** "2 ficam na data delas: uma paga em parte, uma com prazo combinado." Null when none stays. */
export function staysWords(
  kept: readonly Pick<Kept, "why">[],
  what: keyof typeof STAYS,
): string | null {
  if (kept.length === 0) return null;
  const counts = new Map<KeptWhy, number>();
  for (const { why } of kept) counts.set(why, (counts.get(why) ?? 0) + 1);
  const reasons = [...counts].map(([why, count]) => {
    const [one, many] = WHY[why];
    const word = count === 1 ? one : many;
    if (counts.size === 1) return word;
    return count === 1
      ? formatMessage(copyPt.ledgerStaysOneOf, word)
      : formatMessage(copyPt.ledgerStaysSomeOf, count, word);
  });
  return plural(kept.length, [...STAYS[what], reasons.join(", ")]);
}
