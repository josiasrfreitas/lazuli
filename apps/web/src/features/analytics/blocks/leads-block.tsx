"use client";

import type { RouterOutputs } from "@lazuli/api";
import { leadSourceLabels } from "@lazuli/validators";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Block, Figure, type Placed } from "./block";
import { StackRows, type StackRow } from "./charts/stack-bars";
import { dayMonth, people, share } from "./format";
import { unsettled } from "./money-blocks";
import { sumOf } from "./people-model";
import { readOf } from "./use-money";

const LEADS = {
  id: "captacao",
  title: copyPt.blocksLeads,
  caption: copyPt.blocksLeadsCaption,
};
const EVERY_STATUS = "WAITING,ENROLLED,ARCHIVED";

type Origin = RouterOutputs["dashboard"]["leadOrigins"]["origins"][number];

function originRows(origins: readonly Origin[], list: string): StackRow[] {
  return origins.map((row) => ({
    key: row.source ?? "UNSPECIFIED",
    label: row.source ? leadSourceLabels[row.source] : copyPt.notInformed,
    value: formatMessage(copyPt.blocksEnrolledOfLeads, row.enrolled, row.leads),
    href: `${list}&origem=${row.source ?? "UNSPECIFIED"}`,
    segments: [
      {
        key: "enrolled",
        label: copyPt.blocksBecameStudents,
        value: row.enrolled,
        tone: "confirmed",
      },
      {
        key: "rest",
        label: copyPt.blocksNotEnrolled,
        value: row.leads - row.enrolled,
        tone: "pending",
      },
    ],
  }));
}

/** Who arrived in the last ninety days, by where they came from, and who became a student. */
export function useLeadsBlock(): Placed {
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
  const largest = Math.max(...origins.map((row) => row.leads));
  return {
    id: LEADS.id,
    card: (
      <Block
        busy={query.isFetching}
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
        <StackRows label={LEADS.title} max={largest} rows={originRows(origins, list)} />
      </Block>
    ),
  };
}
