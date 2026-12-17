import type { ReactElement } from "react";

import { Scale } from "lucide-react";

import { Button, type BalanceChange, type BalanceRow } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { counted, dayMonth, fullDate, type Balance, type Board } from "./model";

export type Totals = NonNullable<Balance["balance"]>;

const some = (changes: BalanceChange[]): BalanceChange[] =>
  changes.filter(({ value }) => value !== undefined && value > 0);

type Moment = { totals: Totals; day: string };

function upToToday(board: Board, { totals, day }: Moment): BalanceRow[] {
  const changes = some([
    { id: "left", label: copyPt.renewalLeft, value: totals.left, operator: "subtract" },
    { id: "joined", label: copyPt.renewalJoined, value: totals.joined, operator: "add" },
  ]);
  if (!board.source || changes.length === 0) return [];
  return [
    {
      id: "source",
      title: board.source.name,
      opening: { id: "started", label: copyPt.renewalStarted, value: totals.started },
      changes,
      closing: {
        id: "today",
        label: formatMessage(
          day === board.today ? copyPt.formatTodayAt : copyPt.formatIn,
          fullDate(day),
        ),
        value: totals.today,
      },
    },
  ];
}

function nextSemester(board: Board, { totals, day }: Moment): BalanceRow {
  return {
    id: "next",
    title: board.semester.name,
    opening: {
      id: "now",
      label: day === board.today ? copyPt.today : dayMonth(day),
      value: totals.today,
    },
    changes: some([
      {
        id: "leaving",
        label: copyPt.analyticsForecastLeaving,
        value: totals.leaving,
        operator: "subtract",
      },
      {
        id: "finishing",
        label: copyPt.renewalFinishing,
        value: totals.finishing,
        operator: "subtract",
      },
      { id: "out", label: copyPt.renewalMovedOut, value: totals.movedOut, operator: "subtract" },
      { id: "in", label: copyPt.renewalMovedIn, value: totals.movedIn, operator: "add" },
      {
        id: "fresh",
        label: copyPt.analyticsForecastEntrants,
        value: totals.fresh,
        operator: "add",
      },
    ]),
    closing: { id: "forecast", label: copyPt.analyticsForecast, value: totals.forecast },
    note:
      totals.undecided > 0
        ? counted(totals.undecided, [copyPt.renewalOneUndecided, copyPt.renewalManyUndecided])
        : undefined,
  };
}

/** Both sums, as of the day they were taken: today, or a review recorded earlier. */
export const balanceRows = (board: Board, moment: Moment): BalanceRow[] => [
  ...upToToday(board, moment),
  nextSemester(board, moment),
];

/** Opens the balance of the whole school, with the reviews recorded before. */
export function BalanceButton({
  disabled,
  onOpen,
}: {
  disabled: boolean;
  onOpen: () => void;
}): ReactElement {
  return (
    <Button
      aria-label={copyPt.renewalBalance}
      disabled={disabled}
      onClick={onOpen}
      size="icon-sm"
      title={copyPt.renewalBalance}
      variant="ghost"
    >
      <Scale aria-hidden="true" />
    </Button>
  );
}
