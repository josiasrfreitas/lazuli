"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, ChevronDown, Inbox } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Button } from "@lazuli/ui";
import { URGENCY_TONES, URGENT_TONES, type UrgencyTier } from "~/lib/pending-urgency";
import type { HomeGroup } from "./home-parts";
import { useCloseAnchored } from "./home-pending-anchor";
import { PendingChips } from "./home-pending-chips";
import { useLessonPages, usePendingPages, type PendingRowsState } from "./home-pending-data";
import {
  plural,
  type PendingGroupMeta,
  type PendingRow,
  type PendingSubtitle,
} from "./home-pending-rows";
import styles from "./home-pending.module.css";

/** Tier chips only pay off in long lists that are fully loaded; shorter ones read better unfiltered. */
const FILTER_MIN_ROWS = 100;
const SKELETON_ROWS = 4;
/** Ask for the next page while this much of the list is still below the fold. */
const PREFETCH_MARGIN = "0px 0px 160px 0px";
const TIER_WORDS: Record<UrgencyTier, string> = {
  critical: copyPt.critical,
  attention: copyPt.attention2,
  info: "acompanhar",
  calm: copyPt.withinTheTimeLimit,
};
/** Only these tiers earn the gold stripe (frontend README, "Attention gold"). */
const GOLD_TONES: ReadonlySet<UrgencyTier> = new Set(["critical", "attention"]);
const goldMark = (tone: UrgencyTier): "attention" | undefined =>
  GOLD_TONES.has(tone) ? "attention" : undefined;

export type PendingGroupView = {
  meta: PendingGroupMeta;
  /** Null while the count itself is still loading. */
  total: number | null;
  /** The worst tier known for the group; colours its count only. */
  tone: UrgencyTier;
  amount?: string;
  /** One terse fact under the closed title; the open header shows the summary instead. */
  subtitle: PendingSubtitle;
  source:
    | { type: "pages"; kind: HomeGroup["kind"]; today: string }
    | { type: "lessons"; teachers: RouterOutputs["dashboard"]["pendingLessonSummaries"] }
    | { type: "static"; state: PendingRowsState };
};

function GroupGlyph({ meta }: { meta: PendingGroupMeta }): ReactElement {
  const Icon = meta.icon;
  return (
    <span className={styles.glyph} aria-hidden="true">
      <Icon />
    </span>
  );
}

/**
 * A2 · Sanfona limpa: one group per line. A click opens or closes it at once; an open group
 * becomes one quiet surface tinted toward its area, with its cases indented under the title.
 */
export function PendingAccordionGroup({
  group,
  hint,
}: {
  group: PendingGroupView;
  hint: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  // Cases stay mounted after the first open so closing animates; queries run only while open.
  const [opened, setOpened] = useState(false);
  const router = useRouter();
  const id = useId();
  const { meta } = group;
  const item = useRef<HTMLLIElement>(null);
  const closeAnchored = useCloseAnchored();
  const navigate = (): void => router.push(meta.destination.href);
  const toggle = (): void => {
    setOpened(true);
    if (!open) setOpen(true);
    else if (item.current) closeAnchored(item.current, () => setOpen(false));
  };
  return (
    <li
      ref={item}
      className={styles.group}
      data-open={open}
      data-area={meta.area}
      data-mark={goldMark(group.tone)}
    >
      <div className={styles.header}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={id}
          aria-describedby={hint}
          title={formatMessage(
            copyPt.formatClickToExpandOrCollapseDoubleClickOrPress,
            meta.destination.label,
          )}
          // The second click of a double click must not undo the first one.
          onClick={(event: MouseEvent) => {
            if (event.detail > 1) return;
            toggle();
          }}
          onDoubleClick={navigate}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key !== "Enter" || !event.shiftKey) return;
            event.preventDefault();
            navigate();
          }}
        >
          <GroupGlyph meta={meta} />
          <span className={styles.identity}>
            <strong>{meta.title}</strong>
            {open ? <GroupSummary group={group} /> : <GroupSubtitle parts={group.subtitle} />}
          </span>
          <GroupCount total={group.total} tone={group.tone} />
          <ChevronDown className={styles.chevron} aria-hidden="true" />
        </button>
        {open && <DestinationLink meta={meta} />}
      </div>
      <div id={id} className={styles.reveal} inert={!open} data-reveal>
        <div className={styles.clip}>{opened && <GroupCases group={group} open={open} />}</div>
      </div>
    </li>
  );
}

function GroupSubtitle({ parts }: { parts: PendingSubtitle }): ReactElement {
  return (
    <span className={styles.subtitle}>
      {parts.map((item, index) => (
        <Fragment key={item.text}>
          {index > 0 && " · "}
          <span data-tone={item.tone}>{item.text}</span>
        </Fragment>
      ))}
    </span>
  );
}

function GroupSummary({ group }: { group: PendingGroupView }): ReactElement {
  return (
    <span className={styles.summary}>
      <span>
        {group.total === null ? copyPt.loadingProgress : plural(group.total, group.meta.noun)}
      </span>
      {group.amount && <strong> · {group.amount}</strong>}
    </span>
  );
}

function GroupCount({ total, tone }: { total: number | null; tone: UrgencyTier }): ReactElement {
  if (total === null)
    return <span className={styles.countSkeleton} role="status" aria-label={copyPt.loading} />;
  return (
    <span className={styles.count} data-tone={tone}>
      {total.toLocaleString("pt-BR")}
    </span>
  );
}

function DestinationLink({ meta }: { meta: PendingGroupMeta }): ReactElement {
  const label = formatMessage(copyPt.formatOpen, meta.destination.label);
  return (
    <Button
      nativeButton={false}
      variant="ghost"
      size="icon-sm"
      className="shrink-0"
      aria-label={label}
      title={label}
      render={<Link href={meta.destination.href} />}
    >
      <ArrowUpRight aria-hidden="true" />
    </Button>
  );
}

function GroupCases({ group, open }: { group: PendingGroupView; open: boolean }): ReactElement {
  const { source } = group;
  if (source.type === "pages")
    return <PagedCases group={group} kind={source.kind} today={source.today} open={open} />;
  if (source.type === "lessons")
    return <LessonCases group={group} teachers={source.teachers} open={open} />;
  return <CaseList group={group} state={source.state} />;
}

function PagedCases({
  group,
  kind,
  today,
  open,
}: {
  group: PendingGroupView;
  kind: HomeGroup["kind"];
  today: string;
  open: boolean;
}): ReactElement {
  return <CaseList group={group} state={usePendingPages({ kind, today, enabled: open })} />;
}

function LessonCases({
  group,
  teachers,
  open,
}: {
  group: PendingGroupView;
  teachers: RouterOutputs["dashboard"]["pendingLessonSummaries"];
  open: boolean;
}): ReactElement {
  return <CaseList group={group} state={useLessonPages(teachers, open)} />;
}

function bySeverity(rows: PendingRow[]): PendingRow[] {
  return rows.toSorted(
    (left, right) => URGENCY_TONES.indexOf(left.tone) - URGENCY_TONES.indexOf(right.tone),
  );
}

function CaseList({
  group,
  state,
}: {
  group: PendingGroupView;
  state: PendingRowsState;
}): ReactElement {
  const [filter, setFilter] = useState<UrgencyTier | "all">("all");
  const scroller = useRef<HTMLDivElement>(null);
  const complete = !state.hasMore && state.status === "ready";
  const filterable = complete && state.rows.length > FILTER_MIN_ROWS;
  // A complete list reads worst first; a list still paging keeps the server order so rows don't jump.
  const ordered = complete ? bySeverity(state.rows) : state.rows;
  const rows =
    filterable && filter !== "all" ? ordered.filter((row) => row.tone === filter) : ordered;
  return (
    <div className={styles.cases}>
      {filterable && (
        <TierFilter group={group} rows={state.rows} filter={filter} setFilter={setFilter} />
      )}
      <div ref={scroller} className={styles.casesScroll}>
        <CaseRows group={group} state={state} rows={rows} scroller={scroller} />
      </div>
    </div>
  );
}

function CaseRows({
  group,
  state,
  rows,
  scroller,
}: {
  group: PendingGroupView;
  state: PendingRowsState;
  rows: PendingRow[];
  scroller: RefObject<HTMLDivElement | null>;
}): ReactElement {
  if (state.status === "loading")
    return (
      <RowSkeleton rows={Math.min(SKELETON_ROWS, Math.max(1, group.total ?? SKELETON_ROWS))} />
    );
  if (state.status === "error")
    return (
      <Feedback>
        {copyPt.couldNotLoadCases}{" "}
        <button type="button" onClick={state.retry}>
          {copyPt.tryAgain2}
        </button>
      </Feedback>
    );
  if (rows.length === 0)
    return (
      <p className={styles.emptyRows}>
        <Inbox aria-hidden="true" />
        {group.meta.empty}
      </p>
    );
  return (
    <>
      <ul
        className={styles.rows}
        aria-label={formatMessage(copyPt.formatCasesFor, group.meta.title)}
      >
        {rows.map((row) => (
          <CaseRow key={row.id} row={row} />
        ))}
      </ul>
      {state.hasMore && state.more !== "error" && (
        <LoadMoreSentinel scroller={scroller} onVisible={state.loadMore} watch={rows.length} />
      )}
      {state.more === "loading" && <RowSkeleton rows={2} />}
      {state.more === "error" && (
        <Feedback>
          {copyPt.couldNotLoadMoreCases}{" "}
          <button type="button" onClick={state.retry}>
            {copyPt.tryAgain2}
          </button>
        </Feedback>
      )}
    </>
  );
}

/** One calm line per case: truncated name, one urgency fact, the value aligned right. */
function CaseRow({ row }: { row: PendingRow }): ReactElement {
  const context = [row.fact, row.detail, row.amount].filter(Boolean).join(" · ");
  return (
    <li className={styles.rowItem}>
      <Link
        href={row.href}
        className={styles.row}
        data-chips={Boolean(row.chips)}
        aria-label={`${row.title}. ${context}`}
        title={`${row.title} · ${context}`}
      >
        <span className={styles.rowName}>{row.title}</span>
        {row.chips ? (
          <PendingChips labels={row.chips} tone={row.tone} />
        ) : (
          <span className={styles.rowFact} data-tone={row.tone}>
            {row.fact}
          </span>
        )}
        {row.amount && <span className={styles.rowAmount}>{row.amount}</span>}
      </Link>
    </li>
  );
}

/**
 * Asks for the next page as the end of the list nears. The observer is recreated whenever more
 * rows arrive, so a short list that still shows its end keeps loading until it fills the area.
 */
function LoadMoreSentinel({
  scroller,
  onVisible,
  watch,
}: {
  scroller: RefObject<HTMLDivElement | null>;
  onVisible: () => void;
  watch: number;
}): ReactElement {
  const target = useRef<HTMLDivElement>(null);
  const callback = useRef(onVisible);
  useEffect(() => {
    callback.current = onVisible;
  });
  useEffect(() => {
    const element = target.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) callback.current();
      },
      { root: scroller.current, rootMargin: PREFETCH_MARGIN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [scroller, watch]);
  return <div ref={target} className={styles.sentinel} aria-hidden="true" />;
}

function TierFilter({
  group,
  rows,
  filter,
  setFilter,
}: {
  group: PendingGroupView;
  rows: PendingRow[];
  filter: UrgencyTier | "all";
  setFilter: (value: UrgencyTier | "all") => void;
}): ReactElement {
  const tally = (tone: UrgencyTier): number => rows.filter((row) => row.tone === tone).length;
  return (
    <div
      className={styles.filters}
      role="group"
      aria-label={copyPt.filterUrgencyClickAgainActiveFilterSeeAll}
    >
      {URGENT_TONES.filter((tone) => tally(tone) > 0).map((tone) => (
        <FilterChip
          key={tone}
          tone={tone}
          active={filter === tone}
          onClick={() => setFilter(filter === tone ? "all" : tone)}
        >
          {group.meta.tierLabels[tone] ?? TIER_WORDS[tone]} · {tally(tone).toLocaleString("pt-BR")}
        </FilterChip>
      ))}
    </div>
  );
}

function FilterChip({
  tone,
  active,
  onClick,
  children,
}: {
  tone: UrgencyTier;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <button
      type="button"
      className={styles.chip}
      data-tone={tone}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function RowSkeleton({ rows }: { rows: number }): ReactElement {
  return (
    <div className={styles.skeleton} role="status" aria-label={copyPt.loadingGroupCases}>
      {Array.from({ length: rows }, (_value, index) => (
        <span key={index} className={styles.skeletonRow} aria-hidden="true">
          <span data-size="name" />
          <span data-size="fact" />
        </span>
      ))}
    </div>
  );
}

function Feedback({ children }: { children: ReactNode }): ReactElement {
  return (
    <p className={styles.feedback} role="alert">
      {children}
    </p>
  );
}
