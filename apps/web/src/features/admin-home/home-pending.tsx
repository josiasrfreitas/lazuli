"use client";
import { GROUP_OF_KIND } from "./home-pending-groups";
import copyPt from "../../i18n/pt";
import { useId, useRef, type ReactElement } from "react";
import { Inbox } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { EmptyState } from "@lazuli/ui";
import { strongestTier } from "~/lib/pending-urgency";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import type { BusinessData } from "./home-metrics";
import type { InitialDashboardData } from "./home";
import type { HomeData, HomeGroup } from "./home-parts";
import {
  PENDING_REFRESH_MS,
  staticRows,
  useFormationRisk,
  type FormationRisk,
} from "./home-pending-data";
import { CloseAnchorContext, useAnchoredClose } from "./home-pending-anchor";
import { PendingAccordionGroup, type PendingGroupView } from "./home-pending-group";
import {
  agingTier,
  formationRow,
  groupSubtitle,
  homeItemRow,
  lessonPreviewTiers,
  lessonSubtitle,
  overdueSubtitle,
  money,
  overdueRow,
  PENDING_GROUPS,
  type PendingGroupId,
  type PendingGroupMeta,
} from "./home-pending-rows";
import styles from "./home-pending.module.css";

type Teachers = RouterOutputs["dashboard"]["pendingLessonSummaries"];
type OverdueQuery = {
  data: RouterOutputs["dashboard"]["overdueContracts"] | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: () => Promise<object>;
};
const FINANCE_KINDS = new Set<HomeGroup["kind"]>(["contracts", "renewals", "materials"]);
const SKELETON_GROUPS = 5;

/** A2 · Sanfona limpa: one list of groups; each opens in place to show its cases. */
export function HomePending({
  data,
  business,
  loading,
  businessError,
  initialLessons,
}: {
  data: HomeData | undefined;
  business: BusinessData | undefined;
  loading: boolean;
  businessLoading: boolean;
  businessError: boolean;
  initialLessons?: InitialDashboardData["pendingLessons"];
}): ReactElement {
  const { groups, lessons, formation } = useHomePendingGroups({ data, business, initialLessons });
  const quiet = Boolean(data) && groups.length === 0 && !lessons.waiting;
  return (
    <section className={styles.pending} aria-labelledby="home-pending-title">
      <header className={styles.heading}>
        <h2 id="home-pending-title">{copyPt.pendingItems}</h2>
      </header>
      {groups.length > 0 && <PendingList groups={groups} />}
      {!data && loading && <ListSkeleton />}
      {quiet && (
        <EmptyState
          className="min-h-48"
          icon={<Inbox />}
          title={copyPt.noPendingCircumstancesAtThisTime}
        />
      )}
      <PendingNotices
        lessons={{ error: lessons.isError, retry: () => void lessons.refetch() }}
        formation={formation}
        financeUnavailable={Boolean(businessError && data?.canViewFinance)}
      />
    </section>
  );
}

/** Every pending source the list needs, fetched and refreshed together. */
function useHomePendingGroups({
  data,
  business,
  initialLessons,
}: {
  data: HomeData | undefined;
  business: BusinessData | undefined;
  initialLessons: InitialDashboardData["pendingLessons"] | undefined;
}): {
  groups: PendingGroupView[];
  lessons: { waiting: boolean; isError: boolean; refetch: () => Promise<object> };
  formation: FormationRisk;
} {
  const access = useStaffAccess();
  const { teachers, ...lessons } = usePendingLessons(initialLessons);
  const formation = useFormationRisk(data?.today);
  const hasFinance = Boolean(data?.canViewFinance && business && business.overdueCents > 0);
  const overdue = trpc.dashboard.overdueContracts.useQuery(undefined, {
    enabled: hasFinance,
    refetchInterval: PENDING_REFRESH_MS,
  });
  const groups = data
    ? pendingGroups({
        data,
        business: hasFinance ? business : undefined,
        overdue,
        teachers,
        contracts: access.can("contracts-receivables"),
        formation,
      })
    : [];
  return {
    groups,
    lessons,
    formation,
  };
}

/** Unrecorded lessons are listed per teacher, which is teacher performance. */
function usePendingLessons(initialLessons: InitialDashboardData["pendingLessons"] | undefined): {
  /** `null` for a profile that may not see lessons per teacher. */
  teachers: Teachers | null;
  waiting: boolean;
  isError: boolean;
  refetch: () => Promise<object>;
} {
  const byTeacher = useStaffAccess().can("teacher-performance");
  const lessons = trpc.dashboard.pendingLessonSummaries.useQuery(undefined, {
    enabled: byTeacher,
    refetchInterval: PENDING_REFRESH_MS,
    ...(initialLessons
      ? { initialData: initialLessons.data, initialDataUpdatedAt: initialLessons.updatedAt }
      : {}),
  });
  return {
    teachers: byTeacher ? (lessons.data ?? []) : null,
    waiting: byTeacher && lessons.isPending,
    isError: lessons.isError,
    refetch: lessons.refetch,
  };
}

function pendingGroups(input: {
  data: HomeData;
  business: BusinessData | undefined;
  overdue: OverdueQuery;
  /** `null` for a profile that may not see lessons per teacher. */
  teachers: Teachers | null;
  /** Whether the profile sees individual contracts, renewals and materials. */
  contracts: boolean;
  formation: FormationRisk;
}): PendingGroupView[] {
  return PENDING_GROUPS.flatMap((meta) => {
    const view = groupView(meta, input);
    return view && view.total !== 0 ? [view] : [];
  });
}

type GroupInput = Parameters<typeof pendingGroups>[0];

function groupView(meta: PendingGroupMeta, input: GroupInput): PendingGroupView | null {
  const { business, overdue } = input;
  if (meta.id === "overdue") return business ? overdueView(meta, { business, overdue }) : null;
  if (meta.id === "formation") return formationView(meta, input.formation);
  if (meta.id === "lessons")
    return input.teachers
      ? lessonsView(meta, { data: input.data, teachers: input.teachers })
      : null;
  return pagesView(meta, input);
}

function formationView(meta: PendingGroupMeta, formation: FormationRisk): PendingGroupView | null {
  if (formation.plans.length === 0) return null;
  const rows = formation.plans.map((plan) => formationRow(plan, formation.semesterId));
  const tone = strongestTier(rows.map((row) => row.tone));
  return {
    meta: {
      ...meta,
      destination: {
        ...meta.destination,
        href: `/turmas/formacao?semestre=${formation.semesterId}`,
      },
    },
    total: rows.length,
    tone,
    subtitle: [{ text: copyPt.belowTheMinimumOfStudents, tone }],
    source: {
      type: "static",
      state: staticRows({ rows, pending: false, error: false, retry: formation.retry }),
    },
  };
}

function lessonsView(
  meta: PendingGroupMeta,
  { data, teachers }: { data: HomeData; teachers: Teachers },
): PendingGroupView {
  const total = teachers.reduce((sum, teacher) => sum + teacher.total, 0);
  const late = teachers.some((teacher) => teacher.high > 0);
  const lessonGroup = data.groups.find((item) => item.kind === "lessons");
  const preview = lessonPreviewTiers(lessonGroup, data.today);
  return {
    meta,
    total,
    tone: strongestTier([...preview, late ? "attention" : "info"]),
    subtitle: lessonSubtitle({ teachers: teachers.length, group: lessonGroup, today: data.today }),
    source: { type: "lessons", teachers },
  };
}

function pagesView(
  meta: PendingGroupMeta,
  { data, contracts }: Pick<GroupInput, "data" | "contracts">,
): PendingGroupView | null {
  const kind = kindOf(meta.id);
  const group = data.groups.find((item) => item.kind === kind);
  if (!kind || !group || (FINANCE_KINDS.has(kind) && !contracts)) return null;
  const preview = [...group.items, ...(group.historyItem ? [group.historyItem] : [])];
  const tones = preview.flatMap(
    (item) => homeItemRow(kind, { item, today: data.today })?.tone ?? [],
  );
  const history = kind === "appointments" ? (group.historyTotal ?? 0) : 0;
  return {
    meta,
    total: group.total + history,
    tone: strongestTier(tones),
    subtitle: groupSubtitle(group, data.today),
    source: { type: "pages", kind, today: data.today },
  };
}

function overdueView(
  meta: PendingGroupMeta,
  { business, overdue }: { business: BusinessData; overdue: OverdueQuery },
): PendingGroupView {
  const rows = (overdue.data ?? []).map((contract) => overdueRow(contract));
  const cents = overdue.data
    ? overdue.data.reduce((sum, contract) => sum + contract.balanceCents, 0)
    : business.overdueCents;
  return {
    meta,
    total: overdue.data ? rows.length : null,
    tone: overdue.data ? strongestTier(rows.map((row) => row.tone)) : agingTier(business.aging),
    amount: money(cents),
    subtitle: overdueSubtitle(money(cents), overdue.data ? rows : null),
    source: {
      type: "static",
      state: staticRows({
        rows,
        pending: overdue.isPending,
        error: overdue.isError,
        retry: () => void overdue.refetch(),
      }),
    },
  };
}

function kindOf(id: PendingGroupId): HomeGroup["kind"] | undefined {
  const entry = Object.entries(GROUP_OF_KIND).find(([, group]) => group === id);
  return entry?.[0] as HomeGroup["kind"] | undefined;
}

function PendingList({ groups }: { groups: PendingGroupView[] }): ReactElement {
  const hint = useId();
  const panel = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const closeAnchored = useAnchoredClose(panel, spacer);
  return (
    <div ref={panel} className={styles.scrollport}>
      <p id={hint} className="sr-only">
        {copyPt.enterOrSpaceOpensClosesGroupOpensFullList}
      </p>
      <CloseAnchorContext value={closeAnchored}>
        <ul className={styles.groups} aria-label={copyPt.toDoGroups}>
          {groups.map((group) => (
            <PendingAccordionGroup key={group.meta.id} group={group} hint={hint} />
          ))}
        </ul>
      </CloseAnchorContext>
      <div ref={spacer} aria-hidden="true" />
    </div>
  );
}

function ListSkeleton(): ReactElement {
  return (
    <div className={styles.scrollport} role="status" aria-label={copyPt.loadingToDos}>
      <ul className={styles.groups} aria-hidden="true">
        {Array.from({ length: SKELETON_GROUPS }, (_value, index) => (
          <li key={index} className={styles.groupSkeleton}>
            <span data-part="glyph" />
            <span data-part="title" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function PendingNotices({
  lessons,
  formation,
  financeUnavailable,
}: {
  lessons: { error: boolean; retry: () => void };
  formation: FormationRisk;
  financeUnavailable: boolean;
}): ReactElement | null {
  if (!lessons.error && !formation.failed && !financeUnavailable) return null;
  return (
    <div className={styles.notices} role="alert">
      {lessons.error && (
        <p>
          {copyPt.unregisteredLessonsCouldNotBeUpdated}{" "}
          <button type="button" onClick={lessons.retry}>
            {copyPt.tryAgain2}
          </button>
        </p>
      )}
      {formation.failed && (
        <p>
          {copyPt.unableToUpdateClassesAtRisk}{" "}
          <button type="button" onClick={formation.retry}>
            {copyPt.tryAgain2}
          </button>
        </p>
      )}
      {financeUnavailable && <p>{copyPt.financialIsCurrentlyUnavailable}</p>}
    </div>
  );
}
