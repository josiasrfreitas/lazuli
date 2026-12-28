import type { ReactElement } from "react";
import { Checkbox } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { inOrder, isDateOnly, type ScheduleLine } from "./contract-schedule-model";

/**
 * What each month is worth, before and after the change, less the fixed discount: the same base as
 * the open installments. Null when nothing was agreed.
 */
export type AgreedChange = {
  beforeCents: number | null;
  afterCents: number | null;
  fixedDiscountCents: number;
  today: string;
};

/** From the monthly amounts of the contract, which are before the fixed discount. */
export function agreedChange(
  monthly: { before: number | null; after: number | null },
  { fixedDiscountCents, today }: Pick<AgreedChange, "fixedDiscountCents" | "today">,
): AgreedChange {
  const net = (cents: number | null): number | null =>
    cents === null ? null : Math.max(0, cents - fixedDiscountCents);
  return {
    beforeCents: net(monthly.before),
    afterCents: net(monthly.after),
    fixedDiscountCents,
    today,
  };
}

const listed = new Intl.ListFormat("pt-BR");

/** Already posted, still owed, and with the amount it had when the contract was opened. */
function keepsAmount({ before, cents }: ScheduleLine): boolean {
  if (!before || before.waived || before.openPrincipalCents === 0) return false;
  return isDateOnly(before) || cents === before.openPrincipalCents;
}

/**
 * The upcoming installments that still have the old agreed amount. One with an amount of its own,
 * overdue, paid in part or negotiated is not among them.
 */
function followers(lines: readonly ScheduleLine[], change: AgreedChange): ScheduleLine[] {
  const { beforeCents, afterCents, today } = change;
  if (afterCents === null || !beforeCents || afterCents === beforeCents) return [];
  return lines.filter(
    (line) =>
      keepsAmount(line) &&
      !isDateOnly(line.before!) &&
      !line.before!.kept &&
      line.before!.dueDate >= today &&
      line.dueDate >= today &&
      line.cents === beforeCents,
  );
}

/** Nothing is charged any more: an installment that followed the agreement has to leave. */
export const isFree = ({ beforeCents, afterCents }: AgreedChange): boolean =>
  afterCents === 0 && beforeCents !== 0;

/**
 * The schedule with the new agreed amount on the installments that followed the old one. With a
 * full scholarship they leave it, since an open installment is never worth zero.
 */
export function withAgreedAmount(
  lines: readonly ScheduleLine[],
  change: AgreedChange,
): ScheduleLine[] {
  const keys = new Set(followers(lines, change).map(({ key }) => key));
  if (isFree(change)) return lines.filter(({ key }) => !keys.has(key));
  return lines.map((line) => (keys.has(line.key) ? { ...line, cents: change.afterCents } : line));
}

/** Why a full scholarship leaves an installment as it is. */
function whyKept({ before, dueDate }: ScheduleLine, today: string): string {
  if (before && isDateOnly(before)) return copyPt.ledgerKeptPartialOne;
  if (before?.kept) return copyPt.restructureShiftNegotiated;
  if (dueDate < today || (before && before.dueDate < today)) return copyPt.contractStaysOverdue;
  return copyPt.contractStaysOwnAmount;
}

/** The ones a full scholarship leaves to be paid, one by one, each with its reason. */
function keptByName(lines: readonly ScheduleLine[], change: AgreedChange): string | null {
  const gone = new Set(followers(lines, change).map(({ key }) => key));
  const kept = inOrder(lines).filter((line) => keepsAmount(line) && !gone.has(line.key));
  if (kept.length === 0) return null;
  const names = kept.map((line) =>
    formatMessage(
      copyPt.contractStaysOne,
      date(line.dueDate),
      money(
        line.before && isDateOnly(line.before) ? line.before.openPrincipalCents : (line.cents ?? 0),
      ),
      whyKept(line, change.today),
    ),
  );
  return formatMessage(copyPt.contractOpenKeeps, listed.format(names));
}

/** "Parcelas em aberto que continuam como estão: 2 de R$ 300,00 e 2 de R$ 275,00." */
export function keptAmounts(lines: readonly ScheduleLine[], change: AgreedChange): string | null {
  if (change.afterCents === null || change.afterCents === change.beforeCents) return null;
  const amounts = inOrder(lines)
    .filter((line) => keepsAmount(line))
    .map(({ cents }) => cents ?? 0);
  if (amounts.every((cents) => cents === change.afterCents)) return null;
  const counts = new Map<number, number>();
  for (const cents of amounts) counts.set(cents, (counts.get(cents) ?? 0) + 1);
  const groups = [...counts].map(([cents, count]) =>
    formatMessage(copyPt.formatOf3, count, money(cents)),
  );
  return formatMessage(copyPt.contractOpenKeeps, listed.format(groups));
}

function LessFixed({ change }: { change: AgreedChange }): ReactElement | null {
  const { afterCents, fixedDiscountCents: fixed } = change;
  if (fixed <= 0 || !afterCents) return null;
  return (
    <p>
      {formatMessage(
        copyPt.contractLessFixedDiscount,
        money(fixed),
        money(afterCents + fixed),
        money(afterCents),
      )}
    </p>
  );
}
function applyWords(change: AgreedChange, count: number): string {
  const [one, many] = isFree(change)
    ? [copyPt.contractCancelAgreedOne, copyPt.contractCancelAgreedMany]
    : [copyPt.contractApplyAgreedOne, copyPt.contractApplyAgreedMany];
  return formatMessage(
    count === 1 ? one : many,
    money(change.afterCents ?? 0),
    count,
    money(change.beforeCents ?? 0),
  );
}

/** A new agreed amount does not touch what was already posted: says so, and offers to. */
export function AgreedAmount({
  lines,
  change,
  applied,
  disabled,
  onApply,
}: {
  /** As they were before this answer. */
  lines: readonly ScheduleLine[];
  change: AgreedChange;
  applied: boolean;
  disabled: boolean;
  onApply: (applied: boolean) => void;
}): ReactElement | null {
  const kept = isFree(change)
    ? keptByName(lines, change)
    : keptAmounts(applied ? withAgreedAmount(lines, change) : lines, change);
  const { length: count } = followers(lines, change);
  if (!kept && count === 0) return null;
  return (
    <div className="grid gap-2 text-control">
      {kept && (
        <p aria-live="polite">
          {kept} {count === 0 && copyPt.contractOpenHowToChange}
        </p>
      )}
      {count > 0 && <LessFixed change={change} />}
      {count > 0 && (
        <label className="flex items-center gap-2 justify-self-start">
          <Checkbox checked={applied} disabled={disabled} onCheckedChange={onApply} />
          <span>{applyWords(change, count)}</span>
        </label>
      )}
    </div>
  );
}
