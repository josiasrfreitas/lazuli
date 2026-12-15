"use client";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Block, Figure, type Placed, type ShapedMeta } from "./block";
import { RankBars } from "./charts/rank-bars";
import { people } from "./format";
import { unsettled } from "./money-blocks";
import { openClasses } from "./people-model";
import { readOf } from "./use-money";

const CLASSES: ShapedMeta = {
  id: "turmas-com-vaga",
  title: copyPt.blocksOpenClasses,
  caption: copyPt.blocksOpenClassesCaption,
  shape: {
    figures: [
      { value: 1, label: 14 },
      { value: 3, label: 15 },
      { value: 2, label: 13 },
    ],
    body: { kind: "bars", rows: 5, columns: true },
  },
};
/** The class list's own largest page; a school of this size has some thirty classes. */
const ALL_CLASSES = 100;

/** The semester running today; null in the recess, when no class has anyone in it. */
function useCurrentSemester(): {
  read: ReturnType<typeof readOf<{ id: string; period: string } | null>>;
} {
  const query = trpc.dashboard.pedagogicalPeriods.useQuery();
  const latest = query.data?.periods[0];
  const current = latest && latest.end >= query.data!.today ? latest : null;
  return { read: readOf({ ...query, data: query.data ? current : undefined }) };
}

function quietClasses(text: string, href: string): Placed {
  const line = { id: CLASSES.id, text, action: copyPt.blocksOpenClassList, href };
  return { id: CLASSES.id, quiet: line };
}

/** The regular classes that do not fill, each with the seats it still has. */
export function useOpenClassesBlock({ limit }: { limit: number }): Placed {
  const { read: semester } = useCurrentSemester();
  const query = trpc.classes.list.useQuery(
    {
      page: 1,
      pageSize: ALL_CLASSES,
      semesterIds: semester.data ? [semester.data.id] : [],
      scheduleTypes: ["REGULAR"],
      statuses: ["ACTIVE"],
    },
    { enabled: Boolean(semester.data) },
  );
  if (semester.data === undefined) return unsettled(CLASSES, semester);
  if (semester.data === null) return quietClasses(copyPt.blocksNoCurrentSemester, "/turmas");
  if (!query.data) return unsettled(CLASSES, readOf(query));
  const list = `/turmas?tipo=REGULAR&estado=ACTIVE&semestre=${semester.data.id}`;
  const { rows, free, halfEmpty } = openClasses(
    query.data.rows.map((group) => ({
      id: group.id,
      name: group.modelLabel,
      occupancy: group.occupancy,
      capacity: group.capacity,
    })),
  );
  if (rows.length === 0)
    return quietClasses(
      query.data.total === 0 ? copyPt.blocksNoClassesNow : copyPt.blocksAllClassesFull,
      list,
    );
  return {
    id: CLASSES.id,
    card: (
      <Block
        busy={query.isPlaceholderData}
        figures={
          <>
            <Figure format={people} label={copyPt.blocksHalfEmpty} lead value={halfEmpty} />
            <Figure format={people} label={copyPt.blocksFreeSeats} value={free} />
            <Figure
              format={people}
              href={list}
              label={formatMessage(copyPt.blocksRegularClassesIn, semester.data.period)}
              value={query.data.total}
            />
          </>
        }
        href={list}
        meta={CLASSES}
      >
        <RankBars
          flow="columns"
          label={CLASSES.title}
          max={1}
          rows={rows.slice(0, limit).map((row) => ({
            key: row.id,
            label: row.name,
            size: row.filled,
            value: formatMessage(copyPt.blocksSeatsTaken, row.occupancy, row.capacity),
            tone: "received",
            href: `/turmas/${row.id}`,
          }))}
        />
      </Block>
    ),
  };
}
