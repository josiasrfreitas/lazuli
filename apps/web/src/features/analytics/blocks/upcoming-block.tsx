"use client";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Block, Figure, type Placed, type ShapedMeta } from "./block";
import { RankBars, type RankRow } from "./charts/rank-bars";
import { reais } from "./format";
import { latePayables, overdueDates } from "./money-model";
import { unsettled } from "./money-blocks";
import { readOf } from "./use-money";

/*
 * What is to come in beside what is to go out, in the next 7 and 30 days. The longer window holds
 * the shorter, so the rows are compared in pairs and never added up.
 */

const UPCOMING: ShapedMeta = {
  id: "a-vencer",
  title: copyPt.blocksUpcoming,
  caption: copyPt.blocksUpcomingCaption,
  shape: {
    figures: [
      { value: 8, label: 27 },
      { value: 7, label: 9 },
    ],
    body: { kind: "bars", rows: 4 },
  },
};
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
  if (!query.data) return unsettled(UPCOMING, readOf(query));
  const { today, days7, days30 } = query.data;
  const late = latePayables(position.data ?? []);
  if (days30.receivableCents + days30.payableCents + late === 0) return null;
  // Without a recorded expense there is nothing to subtract: what comes in is all it can say.
  const owes = days30.payableCents > 0;
  const left = days30.receivableCents - days30.payableCents;
  return {
    id: UPCOMING.id,
    card: (
      <Block
        busy={query.isPlaceholderData}
        figures={
          <>
            <Figure
              format={reais}
              label={owes ? copyPt.blocksLeftIn30 : formatMessage(copyPt.blocksReceivableIn, MONTH)}
              lead
              value={left}
            />
            {late > 0 ? (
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
      </Block>
    ),
  };
}
