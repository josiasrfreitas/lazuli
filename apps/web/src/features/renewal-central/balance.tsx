import type { ReactElement } from "react";

import { Scale } from "lucide-react";

import {
  BalanceStrip,
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  type BalanceChange,
  type BalanceRow,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { counted, fullDate, type Balance, type Board } from "./model";

type Totals = NonNullable<Balance["balance"]>;

const some = (changes: BalanceChange[]): BalanceChange[] =>
  changes.filter(({ value }) => value !== undefined && value > 0);

function upToToday(board: Board, totals: Totals): BalanceRow[] {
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
        label: formatMessage(copyPt.formatTodayAt, fullDate(board.today)),
        value: totals.today,
      },
    },
  ];
}

function nextSemester(board: Board, totals: Totals): BalanceRow {
  return {
    id: "next",
    title: board.semester.name,
    opening: { id: "now", label: copyPt.today, value: totals.today },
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

/** How today came to be, and what is expected next. The sums come closed from the server. */
export function BalanceButton({ board }: { board: Board | undefined }): ReactElement {
  const totals = board?.balance.balance;
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            aria-label={copyPt.renewalBalance}
            disabled={board === undefined}
            size="icon-sm"
            title={copyPt.renewalBalance}
            variant="ghost"
          />
        }
      >
        <Scale aria-hidden="true" />
      </DialogTrigger>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="gap-4 md:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{copyPt.renewalBalance}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            {board && totals ? (
              <BalanceStrip rows={[...upToToday(board, totals), nextSemester(board, totals)]} />
            ) : (
              <p className="text-control text-muted-foreground">{board?.balance.reason}</p>
            )}
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
