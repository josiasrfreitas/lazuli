"use client";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Block, Figure, type Placed, type ShapedMeta } from "./block";
import { Donut } from "./charts/donut";
import { PairBars } from "./charts/pair-bars";
import { StackBar, StackRows, type Segment } from "./charts/stack-bars";
import { people } from "./format";
import { unsettled } from "./money-blocks";
import { campaignRows, placeRows, sumOf, type Campaign } from "./people-model";
import { readOf } from "./use-money";

/*
 * The school's people: who answered for the next semester, who waits for a class and where there is
 * room, and who studies here. Counts only; a name is one click away, in the list each block opens.
 */

const REENROLLMENT: ShapedMeta = {
  id: "rematricula",
  title: copyPt.reEnrollment,
  caption: copyPt.blocksReenrollmentCaption,
  shape: {
    figures: [
      { value: 3, label: 13 },
      { value: 2, label: 18 },
      { value: 2, label: 14 },
    ],
    body: { kind: "bars", rows: 6, columns: true, total: true },
  },
};
const PLACES: ShapedMeta = {
  id: "espera-vagas",
  title: copyPt.blocksPlaces,
  caption: copyPt.blocksPlacesCaption,
  shape: {
    figures: [
      { value: 2, label: 19 },
      { value: 2, label: 13 },
      { value: 1, label: 10 },
      { value: 1, label: 18 },
    ],
    body: { kind: "pairs", rows: 5 },
  },
};
const AGES: ShapedMeta = {
  id: "idades",
  title: copyPt.studentsByAgeGroup,
  caption: copyPt.blocksAgesCaption,
  shape: { body: { kind: "ring", size: "small", parts: 3 } },
};

const AGES_STACKED: ShapedMeta = {
  ...AGES,
  shape: { body: { kind: "ring", size: "stacked", parts: 3 } },
};

export const PENDING_STUDENTS = "/alunos?rematricula=pendente";
const ACTIVE_STUDENTS = "/alunos?situacoes=active";
export const queueOf = (queue: "regular" | "ppt" | "unspecified"): string =>
  `/interessados?fila=${queue}`;

function segmentsOf(campaign: Campaign): Segment[] {
  return [
    {
      key: "confirmed",
      label: copyPt.blocksConfirmed,
      value: campaign.confirmed,
      tone: "confirmed",
    },
    { key: "pending", label: copyPt.blocksPendingAnswer, value: campaign.pending, tone: "pending" },
    {
      key: "notContinuing",
      label: copyPt.blocksNotContinuing,
      value: campaign.notContinuing,
      tone: "quiet",
    },
  ];
}

/** Who already answered for the next semester; `limit` bounds the stages drawn. */
export function useReenrollmentBlock({ limit }: { limit: number }): Placed {
  const query = trpc.dashboard.reenrollment.useQuery();
  if (!query.data) return unsettled(REENROLLMENT, readOf(query));
  const { semesterName, totals, byStage } = query.data;
  if (semesterName === null || totals.total === 0)
    return {
      id: REENROLLMENT.id,
      quiet: {
        id: REENROLLMENT.id,
        text: semesterName === null ? copyPt.blocksNoNextSemester : copyPt.blocksNobodyToReenroll,
        action: semesterName === null ? copyPt.blocksOpenPlanning : copyPt.blocksOpenFormation,
        href: semesterName === null ? "/planejamento" : "/turmas/formacao",
      },
    };
  const rows = campaignRows(byStage, { limit, rest: copyPt.blocksOtherStages });
  return {
    id: REENROLLMENT.id,
    card: (
      <Block
        busy={query.isPlaceholderData}
        figures={
          <>
            <Figure
              format={people}
              label={copyPt.blocksConfirmed}
              lead
              mark="confirmed"
              value={totals.confirmed}
            />
            <Figure
              format={people}
              href={PENDING_STUDENTS}
              label={copyPt.blocksPendingAnswer}
              mark="pending"
              value={totals.pending}
            />
            <Figure
              format={people}
              label={copyPt.blocksNotContinuing}
              mark="quiet"
              value={totals.notContinuing}
            />
          </>
        }
        href={PENDING_STUDENTS}
        meta={{
          ...REENROLLMENT,
          title: formatMessage(copyPt.blocksReenrollmentFor, semesterName),
        }}
      >
        <StackBar segments={segmentsOf(totals)} size="lead" />
        <StackRows
          label={copyPt.blocksReenrollmentByStage}
          rows={rows.map((row) => ({
            key: row.id,
            label: row.label,
            value: formatMessage(copyPt.blocksConfirmedOf, row.confirmed, row.total),
            segments: segmentsOf(row),
          }))}
        />
      </Block>
    ),
  };
}

const NOBODY_WAITING: Placed = {
  id: PLACES.id,
  quiet: {
    id: PLACES.id,
    text: copyPt.blocksNobodyWaiting,
    action: copyPt.blocksOpenFormation,
    href: "/turmas/formacao",
  },
};

/** Who waits for a regular class beside the seats of the next semester; PPT is its own queue. */
export function usePlacesBlock({ limit }: { limit: number }): Placed {
  const query = trpc.dashboard.pedagogicalDemand.useQuery({});
  if (!query.data) return unsettled(PLACES, readOf(query));
  const { rows: queue, next } = query.data;
  const waiting = sumOf(queue, (row) => row.waiting);
  const ppt = sumOf(queue, (row) => row.waitingPpt);
  const unspecified = sumOf(queue, (row) => row.unspecified);
  const seats = sumOf(next, (row) => row.seats);
  const rows = placeRows(queue, next);
  if (waiting + ppt + unspecified + seats === 0) return NOBODY_WAITING;
  const seatsLabel = next[0]
    ? formatMessage(copyPt.blocksSeatsIn, next[0].semesterName)
    : copyPt.blocksSeatsNext;
  return {
    id: PLACES.id,
    card: (
      <Block
        busy={query.isPlaceholderData}
        figures={
          <>
            <Figure
              format={people}
              href={queueOf("regular")}
              label={copyPt.blocksWaitingClass}
              lead
              value={waiting}
            />
            <Figure format={people} label={seatsLabel} value={seats} />
            <Figure
              format={people}
              href={queueOf("ppt")}
              label={copyPt.blocksWaitingPpt}
              value={ppt}
            />
            {unspecified > 0 ? (
              <Figure
                format={people}
                href={queueOf("unspecified")}
                label={copyPt.formatToBeDefined2}
                value={unspecified}
              />
            ) : null}
          </>
        }
        href={queueOf("regular")}
        meta={PLACES}
        note={next.length === 0 ? copyPt.blocksNoClassesNext : undefined}
      >
        {rows.length > 0 ? (
          <PairBars
            label={PLACES.title}
            rows={rows.slice(0, limit).map((row) => ({
              key: row.id,
              label: row.label,
              first: row.waiting,
              second: row.seats,
              href: row.waiting > 0 ? `${queueOf("regular")}&estagio=${row.id}` : undefined,
            }))}
            sides={[
              { label: copyPt.blocksWaitingShort, tone: "received" },
              { label: copyPt.blocksSeatsShort, tone: "spent" },
            ]}
          />
        ) : null}
      </Block>
    ),
  };
}

/** The ages of the active students, the ring the owner knows from the former home. */
const AGE_COLOR = {
  children: "var(--chart-2)",
  teens: "var(--chart-3)",
  adults: "var(--chart-1)",
  unknown: "var(--muted-foreground)",
} as const;
const AGE_LABEL = {
  children: copyPt.blocksAgeChildren,
  teens: copyPt.blocksAgeTeens,
  adults: copyPt.blocksAgeAdults,
  unknown: copyPt.blocksAgeUnknown,
} as const;

/** `stacked` puts the parts under the ring, for the narrow and tall card of the Início. */
export function useAgesBlock({ stacked = false }: { stacked?: boolean } = {}): Placed {
  const query = trpc.dashboard.studentAges.useQuery();
  if (!query.data) return unsettled(stacked ? AGES_STACKED : AGES, readOf(query));
  const { total, groups } = query.data;
  if (total === 0)
    return {
      id: AGES.id,
      quiet: {
        id: AGES.id,
        text: copyPt.noActiveStudents,
        action: copyPt.blocksOpenStudents,
        href: "/alunos",
      },
    };
  return {
    id: AGES.id,
    card: (
      <Block busy={query.isPlaceholderData} href={ACTIVE_STUDENTS} meta={AGES}>
        <Donut
          label={AGES.title}
          size={stacked ? "stacked" : "small"}
          slices={groups
            .filter((group) => group.id !== "unknown" || group.count > 0)
            .map((group) => ({
              key: group.id,
              label: AGE_LABEL[group.id],
              value: group.count,
              color: AGE_COLOR[group.id],
            }))}
          total={total}
          unit={copyPt.active2}
        />
      </Block>
    ),
  };
}
