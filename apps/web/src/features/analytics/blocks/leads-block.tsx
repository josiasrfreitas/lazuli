"use client";

import type { RouterOutputs } from "@lazuli/api";
import { leadSourceLabels } from "@lazuli/validators";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Block, Figure, type Placed, type ShapedMeta } from "./block";
import { StackRows, type StackRow } from "./charts/stack-bars";
import { dayMonth, people, share } from "./format";
import { unsettled } from "./money-blocks";
import { sumOf } from "./people-model";
import { readOf } from "./use-money";

const LEADS: ShapedMeta = {
  id: "captacao",
  title: copyPt.blocksLeads,
  caption: copyPt.blocksLeadsCaption,
  shape: {
    figures: [
      { value: 2, label: 22 },
      { value: 1, label: 17 },
    ],
    body: { kind: "bars", rows: 5, columns: true },
  },
};
const EVERY_STATUS = "WAITING,ENROLLED,ARCHIVED";

type Origin = RouterOutputs["dashboard"]["leadOrigins"]["origins"][number];

/** The origins with most leads; past `limit` the rest share one last row, so the rows add up. */
function originRows(
  origins: readonly Origin[],
  { list, limit }: { list: string; limit: number },
): StackRow[] {
  const ranked = origins.toSorted((first, second) => second.leads - first.leads);
  const shown = ranked.length > limit ? ranked.slice(0, limit - 1) : ranked;
  const rest = ranked.slice(shown.length);
  const groups = [
    ...shown.map((origin) => ({
      label: origin.source ? leadSourceLabels[origin.source] : copyPt.notInformed,
      origins: [origin],
    })),
    ...(rest.length > 0 ? [{ label: copyPt.blocksOtherOrigins, origins: rest }] : []),
  ];
  return groups.map((group) => {
    const keys = group.origins.map((origin) => origin.source ?? "UNSPECIFIED").join(",");
    const leads = sumOf(group.origins, (origin) => origin.leads);
    const enrolled = sumOf(group.origins, (origin) => origin.enrolled);
    return {
      key: keys,
      label: group.label,
      value: formatMessage(copyPt.blocksEnrolledOfLeads, enrolled, leads),
      href: `${list}&origem=${keys}`,
      segments: [
        {
          key: "enrolled",
          label: copyPt.blocksBecameStudents,
          value: enrolled,
          tone: "confirmed",
        },
        { key: "rest", label: copyPt.blocksNotEnrolled, value: leads - enrolled, tone: "pending" },
      ],
    };
  });
}

/** Who arrived in the last ninety days, by where they came from, and who became a student. */
export function useLeadsBlock({ limit }: { limit: number }): Placed {
  const query = trpc.dashboard.leadOrigins.useQuery();
  if (!query.data) return unsettled(LEADS, readOf(query));
  const { from, through, origins } = query.data;
  const leads = sumOf(origins, (row) => row.leads);
  const enrolled = sumOf(origins, (row) => row.enrolled);
  if (leads === 0)
    return {
      id: LEADS.id,
      quiet: {
        id: LEADS.id,
        text: copyPt.blocksNoLeads,
        action: copyPt.blocksOpenLeads,
        href: "/interessados",
      },
    };
  const list = `/interessados?situacao=${EVERY_STATUS}&desde=${from}`;
  const rows = originRows(origins, { list, limit });
  const largest = Math.max(...rows.map((row) => sumOf(row.segments, (segment) => segment.value)));
  return {
    id: LEADS.id,
    card: (
      <Block
        busy={query.isPlaceholderData}
        figures={
          <>
            <Figure
              format={people}
              href={list}
              label={formatMessage(copyPt.blocksArrivedBetween, dayMonth(from), dayMonth(through))}
              lead
              value={leads}
            />
            <Figure
              detail={
                enrolled > 0
                  ? formatMessage(copyPt.blocksShareOfLeads, share(enrolled / leads))
                  : null
              }
              format={people}
              href={`/interessados?situacao=ENROLLED&desde=${from}`}
              label={copyPt.blocksBecameStudents}
              mark="confirmed"
              value={enrolled}
            />
          </>
        }
        href={list}
        meta={LEADS}
      >
        <StackRows label={LEADS.title} max={largest} rows={rows} />
      </Block>
    ),
  };
}
