"use client";

import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";

import { formatBRLFromCents } from "~/lib/format";
import { URGENT_TONES, type UrgencyTier } from "~/lib/pending-urgency";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { PendingRow } from "../admin-home/home-pending-rows";
import motion from "../catalog-blocks/motion.module.css";
import styles from "./inicio.module.css";
import {
  CASES_PAGE,
  useFormationCases,
  useLessonCases,
  useOverdueCases,
  usePagedCases,
  type CasesState,
  type CaseSource,
} from "./pending-cases";
import type { PanelGroup } from "./pending-model";
import { tierLabel } from "./pending-tiers";

/*
 * The cases of an open group, all of them: the first ones are already there, the rest arrive in
 * pages as the list scrolls inside its own height, so neither the panel nor the groups below move.
 */

/** Below this a list reads better unfiltered. */
const FILTER_MIN_ROWS = 100;
/** Ask for the next page while this much of the list is still below the fold. */
const PREFETCH = "0px 0px 160px 0px";

function CaseLine({ row }: { row: PendingRow }): ReactElement {
  return (
    <li>
      <Link className={styles.caseLine} data-tone={row.tone} href={row.href}>
        <span className={styles.caseTitle}>{row.title}</span>
        <span className={styles.caseFact}>{row.amount ?? row.fact}</span>
        {row.detail ? <span className={styles.caseDetail}>{row.detail}</span> : null}
      </Link>
    </li>
  );
}

function CaseSkeletons({ count }: { count: number }): ReactElement | null {
  if (count <= 0) return null;
  return (
    <div aria-label={copyPt.loadingGroupCases} className={styles.casePlaceholders} role="status">
      {Array.from({ length: count }, (_slot, index) => (
        <span className={cn(styles.casePlaceholder, motion.shimmer)} key={index} />
      ))}
    </div>
  );
}

function Failure({ message, retry }: { message: string; retry: () => void }): ReactElement {
  return (
    <p className={cn(styles.caseFailure, motion.fade)} role="alert">
      {message}
      <Button onClick={retry} size="sm" variant="secondary">
        {copyPt.tryAgain2}
      </Button>
    </p>
  );
}

/** Asks for the next page as the end of the list nears; `watch` re-arms it after each page. */
function NextPage({
  scroller,
  onNear,
  watch,
}: {
  scroller: RefObject<HTMLDivElement | null>;
  onNear: () => void;
  watch: number;
}): ReactElement {
  const target = useRef<HTMLDivElement>(null);
  const latest = useRef(onNear);
  useEffect(() => {
    latest.current = onNear;
  });
  useEffect(() => {
    if (!target.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) latest.current();
      },
      { root: scroller.current, rootMargin: PREFETCH },
    );
    observer.observe(target.current);
    return () => observer.disconnect();
  }, [scroller, watch]);
  return <div aria-hidden="true" className="h-px" ref={target} />;
}

function UrgencyFilter({
  group,
  rows,
  value,
  onChange,
}: {
  group: PanelGroup;
  rows: readonly PendingRow[];
  value: UrgencyTier | null;
  onChange: (value: UrgencyTier | null) => void;
}): ReactElement {
  const tally = (tone: UrgencyTier): number => rows.filter((row) => row.tone === tone).length;
  return (
    <div
      aria-label={copyPt.filterUrgencyClickAgainActiveFilterSeeAll}
      className={styles.caseFilter}
      role="group"
    >
      {URGENT_TONES.filter((tone) => tally(tone) > 0).map((tone) => (
        <Button
          aria-pressed={value === tone}
          key={tone}
          onClick={() => onChange(value === tone ? null : tone)}
          size="sm"
          variant={value === tone ? "secondary" : "ghost"}
        >
          {tierLabel(group.meta.id, tone)} · {tally(tone).toLocaleString("pt-BR")}
        </Button>
      ))}
    </div>
  );
}

/** The group's total in reais; its line is there from the start, so the sum lands in place. */
function Balance({ cents }: { cents: number | undefined }): ReactElement {
  return (
    <p className={styles.caseBalance}>
      <span>{copyPt.overdueTotalBooked}</span>
      {cents === undefined ? (
        <span className={cn(styles.countPlaceholder, motion.shimmer)} />
      ) : (
        <strong className={motion.fade}>{formatBRLFromCents(cents)}</strong>
      )}
    </p>
  );
}

/** What the list says besides its cases: what is still coming and what did not come. */
function CaseProgress({
  state,
  waiting,
  remaining,
  scroller,
}: {
  state: CasesState;
  /** Lines the first page will fill beyond the ones already shown. */
  waiting: number;
  remaining: number;
  scroller: RefObject<HTMLDivElement | null>;
}): ReactElement {
  if (state.status === "loading") return <CaseSkeletons count={waiting} />;
  if (state.status === "error")
    return <Failure message={copyPt.couldNotLoadCases} retry={state.retry} />;
  if (state.more === "error")
    return <Failure message={copyPt.couldNotLoadMoreCases} retry={state.retry} />;
  return (
    <>
      {state.hasMore ? (
        <NextPage onNear={state.loadMore} scroller={scroller} watch={state.rows.length} />
      ) : null}
      {state.more === "loading" ? (
        <CaseSkeletons count={Math.min(CASES_PAGE, Math.max(1, remaining))} />
      ) : null}
    </>
  );
}

function CaseList({ group, state }: { group: PanelGroup; state: CasesState }): ReactElement {
  const [filter, setFilter] = useState<UrgencyTier | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const ready = state.status === "ready";
  const rows = ready ? state.rows : group.rows;
  const filterable = ready && !state.hasMore && rows.length > FILTER_MIN_ROWS;
  const narrowed = filterable && filter ? rows.filter((row) => row.tone === filter) : rows;
  return (
    <>
      {group.meta.id === "overdue" ? <Balance cents={state.balanceCents} /> : null}
      <div className={motion.expand} data-open={filterable} inert={!filterable}>
        <div>
          {filterable ? (
            <UrgencyFilter group={group} onChange={setFilter} rows={rows} value={filter} />
          ) : null}
        </div>
      </div>
      <div className={styles.casesScroll} ref={scroller}>
        <ul
          aria-label={formatMessage(copyPt.formatCasesFor, group.meta.title)}
          className={cn(styles.cases, motion.stagger)}
        >
          {(narrowed.length > 0 ? narrowed : rows).map((row) => (
            <CaseLine key={row.id} row={row} />
          ))}
        </ul>
        <CaseProgress
          remaining={group.count - rows.length}
          scroller={scroller}
          state={state}
          waiting={Math.min(CASES_PAGE, group.count) - rows.length}
        />
      </div>
    </>
  );
}

type Opened<T extends CaseSource["type"]> = {
  group: PanelGroup;
  source: Extract<CaseSource, { type: T }>;
  enabled: boolean;
};

function PagedCases({ group, source, enabled }: Opened<"pages">): ReactElement {
  return <CaseList group={group} state={usePagedCases(source, enabled)} />;
}

function LessonCases({ group, enabled }: Opened<"lessons">): ReactElement {
  return <CaseList group={group} state={useLessonCases(enabled)} />;
}

function OverdueCases({ group, enabled }: Opened<"overdue">): ReactElement {
  return <CaseList group={group} state={useOverdueCases(enabled)} />;
}

function FormationCases({ group, source, enabled }: Opened<"formation">): ReactElement {
  return <CaseList group={group} state={useFormationCases(source.semesterId, enabled)} />;
}

/** The cases `dashboard.pendingWork` already brought, when they are all the group has. */
function previewState(group: PanelGroup): CasesState {
  return {
    rows: group.rows,
    status: "ready",
    more: "idle",
    hasMore: false,
    loadMore: () => {},
    retry: () => {},
    balanceCents: group.balanceCents,
  };
}

/** Every case of a group; the ones beyond the first are read only while it is `open`. */
export function GroupCases({ group, open }: { group: PanelGroup; open: boolean }): ReactElement {
  const { source } = group;
  if (!group.hasMore || !source) return <CaseList group={group} state={previewState(group)} />;
  switch (source.type) {
    case "pages": {
      return <PagedCases enabled={open} group={group} source={source} />;
    }
    case "lessons": {
      return <LessonCases enabled={open} group={group} source={source} />;
    }
    case "overdue": {
      return <OverdueCases enabled={open} group={group} source={source} />;
    }
    case "formation": {
      return <FormationCases enabled={open} group={group} source={source} />;
    }
  }
}
