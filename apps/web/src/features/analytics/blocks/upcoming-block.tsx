"use client";

import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Block, Figure, PartFailed, type Placed } from "./block";
import { UPCOMING } from "./metas";
import { RankBars, type RankRow } from "./charts/rank-bars";
import { reais } from "./format";
import { latePayables, overdueDates } from "./money-model";
import { unsettled } from "./money-blocks";
import { partOf, readOf, type Part } from "./use-money";

/*
 * What is to come in beside what is to go out, in the next 7 and 30 days. The longer window holds
 * the shorter, so the rows are compared in pairs and never added up.
 */

const WEEK = 7;
const MONTH = 30;

type Window = { receivableCents: number; payableCents: number };

function windowRows(today: string, { days, window }: { days: number; window: Window }): RankRow[] {
  const { from, to } = overdueDates(today, { from: -days, to: -1 });
  return [
    {
      key: `in-${days}`,
      label: formatMessage(copyPt.blocksReceivableIn, days),
      size: window.receivableCents,
      value: reais(window.receivableCents),
      tone: "received",
      href: `/recebiveis?situacoes=DUE_THIS_MONTH,UPCOMING&vencimentoDe=${from}&vencimentoAte=${to}`,
    },
    {
      key: `out-${days}`,
      label: formatMessage(copyPt.blocksPayableIn, days),
      size: window.payableCents,
      value: reais(window.payableCents),
      tone: "spent",
      href: `/parcelas-a-pagar?de=${from}&ate=${to}`,
    },
  ];
}

export function useUpcomingBlock(enabled: boolean): Placed {
  const query = trpc.finance.upcoming.useQuery(undefined, { enabled });
  const position = trpc.finance.payablesPosition.useQuery(undefined, { enabled });
  if (!enabled) return null;
  const part = partOf(position);
  if (!query.data || !part.settled)
    return unsettled(UPCOMING, readOf({ ...query, data: undefined }));
  const { days30 } = query.data;
  const coming = days30.receivableCents + days30.payableCents;
  if (!position.data && coming === 0)
    return unsettled(UPCOMING, readOf({ ...position, data: undefined }));
  // Null is unknown, said in words with a retry: only an answer can say that nothing is late.
  const late = position.data ? latePayables(position.data) : null;
  if (coming === 0 && late === 0) return null;
  return { id: UPCOMING.id, card: <Upcoming late={late} part={part} windows={query.data} /> };
}

type Windows = { today: string; days7: Window; days30: Window };

function Upcoming({
  windows: { today, days7, days30 },
  late,
  part,
}: {
  windows: Windows;
  /** Null while it is not known: the read failed. */
  late: number | null;
  part: Part;
}): ReactElement {
  // Without a recorded expense there is nothing to subtract: what comes in is all it can say.
  const owes = days30.payableCents > 0;
  const left = days30.receivableCents - days30.payableCents;
  return (
    <Block
      figures={
        <>
          <Figure
            format={reais}
            label={owes ? copyPt.blocksLeftIn30 : formatMessage(copyPt.blocksReceivableIn, MONTH)}
            lead
            value={left}
          />
          {late !== null && late > 0 ? (
            <Figure
              format={reais}
              href={`/parcelas-a-pagar?ate=${overdueDates(today, { from: 1, to: null }).to}`}
              label={copyPt.blocksLate}
              tone="negative"
              value={late}
            />
          ) : null}
        </>
      }
      href="/parcelas-a-pagar"
      meta={UPCOMING}
    >
      <RankBars
        label={UPCOMING.title}
        rows={[
          ...windowRows(today, { days: WEEK, window: days7 }),
          ...windowRows(today, { days: MONTH, window: days30 }),
        ].filter((row) => owes || row.tone === "received")}
      />
      {late === null ? <PartFailed part={part} text={copyPt.blocksLateFailed} /> : null}
    </Block>
  );
}
