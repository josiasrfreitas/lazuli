import type { ReactElement } from "react";
import { Checkbox } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { inOrder, isDateOnly, type ScheduleLine } from "./contract-schedule-model";

/** What was agreed for each month, before and after the change. Null when nothing was. */
export type AgreedChange = {
  beforeCents: number | null;
  afterCents: number | null;
  today: string;
};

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
  if (!afterCents || afterCents === beforeCents) return [];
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

/** The schedule with the new agreed amount on the installments that followed the old one. */
export function withAgreedAmount(
  lines: readonly ScheduleLine[],
  change: AgreedChange,
): ScheduleLine[] {
  const keys = new Set(followers(lines, change).map(({ key }) => key));
  return lines.map((line) => (keys.has(line.key) ? { ...line, cents: change.afterCents } : line));
}

/** "As 4 em aberto continuam com o valor que têm: 2 de R$ 300,00 e 2 de R$ 275,00." */
export function keptAmounts(lines: readonly ScheduleLine[], change: AgreedChange): string | null {
  if (change.afterCents === null || change.afterCents === change.beforeCents) return null;
  const amounts = inOrder(lines)
    .filter((line) => keepsAmount(line))
    .map(({ cents }) => cents ?? 0);
  if (amounts.every((cents) => cents === change.afterCents)) return null;
  const [first = 0] = amounts;
  if (amounts.length === 1) return formatMessage(copyPt.contractOpenKeepsOne, money(first));
  const counts = new Map<number, number>();
  for (const cents of amounts) counts.set(cents, (counts.get(cents) ?? 0) + 1);
  if (counts.size === 1)
    return formatMessage(copyPt.contractOpenKeepsSame, amounts.length, money(first));
  const groups = [...counts].map(([cents, count]) =>
    formatMessage(copyPt.contractOpenKeepsGroup, count, money(cents)),
  );
  return formatMessage(copyPt.contractOpenKeepsMany, amounts.length, listed.format(groups));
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
  const kept = keptAmounts(applied ? withAgreedAmount(lines, change) : lines, change);
  const { length: count } = followers(lines, change);
  if (!kept && count === 0) return null;
  const offer = count === 1 ? copyPt.contractApplyAgreedOne : copyPt.contractApplyAgreedMany;
  return (
    <div className="grid gap-2">
      {kept && (
        <p aria-live="polite">
          {kept} {count === 0 && copyPt.contractOpenHowToChange}
        </p>
      )}
      {count > 0 && (
        <label className="flex items-start gap-2 justify-self-start">
          <Checkbox checked={applied} disabled={disabled} onCheckedChange={onApply} />
          <span>
            {formatMessage(
              offer,
              money(change.afterCents ?? 0),
              count,
              money(change.beforeCents ?? 0),
            )}
          </span>
        </label>
      )}
    </div>
  );
}
