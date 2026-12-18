import type { ReactElement } from "react";

import { cn } from "../lib/utils";
import { InlineSkeleton } from "./inline-skeleton";

const SIGNS = { add: "+", subtract: "−", equals: "=" } as const;

export type BalanceTerm = {
  id: string;
  label: string;
  /** Leave undefined while it loads: the labels stay where they are. */
  value: number | undefined;
};
export type BalanceChange = BalanceTerm & { operator: "add" | "subtract" };
export type BalanceRow = {
  id: string;
  title: string;
  opening: BalanceTerm;
  /** The caller leaves out what is zero, and makes sure the sum closes. */
  changes: readonly BalanceChange[];
  closing: BalanceTerm;
  /** What may still move the total, such as "41 a definir". */
  note?: string | undefined;
};

const format = new Intl.NumberFormat("pt-BR");

function Figure({
  term,
  sign,
  strong = false,
}: {
  term: BalanceTerm;
  sign?: string;
  strong?: boolean;
}): ReactElement {
  return (
    <div className="flex items-baseline gap-2">
      {sign && (
        <span aria-hidden="true" className="text-h3 text-muted-foreground">
          {sign}
        </span>
      )}
      <div className="grid">
        <strong
          className={cn(
            "font-display text-h1 font-medium lining-nums tabular-nums",
            strong && "text-heading",
          )}
        >
          {term.value === undefined ? (
            <InlineSkeleton className="h-6 w-12" shape="block" />
          ) : (
            <span className="lz-arrive inline-block" key={term.value}>
              {format.format(term.value)}
            </span>
          )}
        </strong>
        <span className="text-caption text-muted-foreground">{term.label}</span>
      </div>
    </div>
  );
}

function Row({ row }: { row: BalanceRow }): ReactElement {
  return (
    <section
      aria-label={row.title}
      className="grid grid-cols-2 items-end gap-x-6 gap-y-3 sm:grid-cols-[4.5rem_repeat(4,minmax(0,1fr))]"
    >
      <h3 className="col-span-2 self-center text-control font-semibold sm:col-span-1">
        {row.title}
      </h3>
      <Figure term={row.opening} />
      <div className="col-span-2 flex flex-wrap gap-x-8 gap-y-3">
        {row.changes.map((term) => (
          <Figure key={term.id} sign={SIGNS[term.operator]} term={term} />
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-x-3">
        <Figure sign={SIGNS.equals} strong term={row.closing} />
        {row.note && (
          <span className="lz-arrive text-caption font-medium text-warning" key={row.note}>
            {row.note}
          </span>
        )}
      </div>
    </section>
  );
}

/** Sums written out: where it started, what came in and out, and where it ends. Figures only. */
export function BalanceStrip({ rows }: { rows: readonly BalanceRow[] }): ReactElement {
  return (
    <div className="grid gap-4 rounded-lg bg-background p-4" data-slot="balance-strip">
      {rows.map((row) => (
        <Row key={row.id} row={row} />
      ))}
    </div>
  );
}
