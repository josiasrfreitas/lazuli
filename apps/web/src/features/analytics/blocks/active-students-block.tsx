"use client";

import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Block, Figure, Legend, type Placed, type ShapedMeta } from "./block";
import { CountChart, type CountRow } from "./charts/count-chart";
import { axisMonth, dayMonth, monthYear, people } from "./format";
import { unsettled } from "./money-blocks";
import { readOf } from "./use-money";

const ACTIVE: ShapedMeta = {
  id: "alunos-em-turma",
  title: copyPt.blocksStudentsInClass,
  caption: copyPt.blocksStudentsInClassCaption,
  shape: {
    figures: [
      { value: 3, label: 16 },
      { value: 3, label: 18 },
    ],
    legend: [copyPt.blocksEndOfMonth, copyPt.blocksMonthInProgress],
    body: { kind: "plot" },
  },
};

type Month = { month: string; active: number | null };

/** Today's count, beside the one of the last month that closed with classes. */
function ActiveFigures({
  current,
  last,
  through,
}: {
  current: Month;
  last: Month | undefined;
  through: string;
}): ReactElement {
  return (
    <>
      {current.active === null ? null : (
        <Figure
          format={people}
          label={formatMessage(copyPt.blocksInClassOn, dayMonth(through))}
          lead
          value={current.active}
        />
      )}
      {last && last.active !== null ? (
        <Figure
          format={people}
          label={formatMessage(copyPt.blocksEndOf, monthYear(last.month))}
          lead={current.active === null}
          value={last.active}
        />
      ) : null}
    </>
  );
}

function countRows(
  months: readonly Month[],
  { current, through }: { current: Month; through: string },
): CountRow[] {
  return [
    ...months.map((row) => ({
      key: row.month,
      name: monthYear(row.month),
      closed: row.active,
      partial: null,
      missing: copyPt.break,
    })),
    {
      key: current.month,
      name: monthYear(current.month),
      closed: null,
      partial: current.active,
      detail: formatMessage(copyPt.formatUntil2, dayMonth(through)),
      missing: copyPt.break,
    },
  ];
}

/**
 * Students in a class at the end of each month. A month that ends in the recess has no class to
 * count, so the line breaks there instead of falling to zero.
 */
export function useActiveStudentsBlock(): Placed {
  const query = trpc.dashboard.activeStudents.useQuery();
  if (!query.data) return unsettled(ACTIVE, readOf(query));
  const { through, closed, current } = query.data;
  const first = closed.findIndex((row) => (row.active ?? 0) > 0);
  const months = first === -1 ? [] : closed.slice(first);
  if (months.length === 0 && !current.active) return null;
  const last = months.findLast((row) => row.active !== null);
  return {
    id: ACTIVE.id,
    card: (
      <Block
        busy={query.isPlaceholderData}
        figures={<ActiveFigures current={current} last={last} through={through} />}
        legend={
          <Legend
            items={[
              { label: copyPt.blocksEndOfMonth, mark: "line", tone: "received" },
              {
                label: formatMessage(copyPt.formatUntil2, dayMonth(through)),
                mark: "open",
                tone: "received",
              },
            ]}
          />
        }
        meta={ACTIVE}
        note={
          months.some((row) => row.active === null) ? copyPt.blocksRecessBreaksTheLine : undefined
        }
      >
        <CountChart
          format={people}
          label={ACTIVE.title}
          period={copyPt.month}
          rows={countRows(months, { current, through })}
          tick={axisMonth}
          value={ACTIVE.title}
        />
      </Block>
    ),
  };
}
