"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useId, useState, type ReactElement } from "react";
import Link from "next/link";
import { ArrowRight, CheckCheck, ChevronDown } from "lucide-react";
import { InlineSkeleton } from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";
import { Panel } from "./kit/kit";
import { Retry } from "./home-insights";
import styles from "./home.module.css";
import type { HomeData, PendingLesson } from "./home-parts";
import type { HomeState } from "./home-state";

const PLANNING_ACTION = copyPt.consultPlanning;

type Item = { name: string; context: string; action: string; href: string; overdue?: boolean };
type Group = { id: string; title: string; items: Item[] };
const PAGE_SIZE = 5;

function appointment(row: HomeData["appointments"][number]): Item {
  return {
    name: row.studentName,
    context: [
      row.overdue ? copyPt.pendingRegistration : copyPt.scheduled,
      formatDateOnlyBR(row.date),
      row.startTime,
    ].join(" · "),
    action: row.overdue ? copyPt.registerAppointment : copyPt.consultMeeting,
    href: `/professor/atendimentos?encontro=${row.id}`,
    overdue: row.overdue,
  };
}
function visitItem(row: HomeData["visits"][number]): Item {
  const action = row.canRecord ? copyPt.registerMeeting : copyPt.consultMeeting;
  return {
    name: row.studentName,
    context: [
      row.kind === "PLACEMENT" ? copyPt.placementTest : copyPt.trial,
      formatDateOnlyBR(row.date),
      row.startTime,
    ].join(" · "),
    action: row.correctionPending ? copyPt.fixPlacementTest : action,
    href: `/professor/experimentais?encontro=${row.id}`,
  };
}
function planningItems(data: HomeData): Item[] {
  const pacing = data.pacing.map((row) => ({
    name: row.studentName ?? row.className,
    context: [
      row.studentName && row.className,
      row.reference,
      row.basis === "STEP" ? copyPt.step : copyPt.page,
      formatMessage(copyPt.formatOfPlanned, row.actual, row.expected),
    ]
      .filter(Boolean)
      .join(" · "),
    action: PLANNING_ACTION,
    href: row.href,
  }));
  return [
    ...pacing,
    ...data.missingPlans.map((row) => ({
      name: row.studentName ?? row.className,
      context: [row.studentName && row.className, copyPt.planningUndefined]
        .filter(Boolean)
        .join(" · "),
      action: PLANNING_ACTION,
      href: row.href,
    })),
  ];
}
function groups(data: HomeData, lessons: PendingLesson[]): Group[] {
  return [
    {
      id: "aulas",
      title: copyPt.lessonsWithoutRegistration,
      items: lessons.map((row) => ({
        name: row.className,
        context: `${formatDateOnlyBR(row.date)} · ${row.startTime}–${row.endTime}`,
        action: "Fazer chamada",
        overdue: true,
        href: `/professor/agenda/${row.id}/chamada`,
      })),
    },
    {
      id: "avaliacoes",
      title: copyPt.undoableReviews,
      items: [
        ...data.assessmentAppointments.map((row) => appointment(row)),
        ...data.assessments.map((row) => ({
          name: row.studentName,
          context: `${row.className} · ${row.stageName} · ${row.missingGrades} ${row.missingGrades === 1 ? copyPt.outstandingGrade : copyPt.outstandingGrades}`,
          action: "Lançar notas",
          href: `/professor/alunos/${row.studentId}?secao=notas&progresso=${row.progressId}`,
        })),
      ],
    },
    {
      id: "atendimentos",
      title: copyPt.services,
      items: [...data.pendingAppointments, ...data.appointments].map((row) => appointment(row)),
    },
    {
      id: "experimentais",
      title: copyPt.trialLessonsAndPlacementTests,
      items: data.visits.map((row) => visitItem(row)),
    },
    {
      id: "provas",
      title: copyPt.proximateTest,
      items: data.exams.map((row) => ({
        name: row.title,
        context: [row.className, row.studentName, formatDateOnlyBR(row.date)]
          .filter(Boolean)
          .join(" · "),
        action: PLANNING_ACTION,
        href: row.href,
      })),
    },
    {
      id: "planejamento",
      title: copyPt.planningToReview,
      items: planningItems(data),
    },
  ];
}
export function TeacherHomePending({
  home,
  pending,
}: Pick<HomeState, "home" | "pending">): ReactElement {
  const populated =
    home.data && pending.data
      ? groups(home.data, pending.data).filter((group) => group.items.length > 0)
      : undefined;
  return (
    <Panel
      title={copyPt.pendingItems}
      labelledBy="teacher-pending-title"
      description={
        populated && populated.length > 0
          ? formatMessage(
              copyPt.formatItemsWaitingForYou,
              populated.reduce((sum, group) => sum + group.items.length, 0),
            )
          : undefined
      }
    >
      <PendingBody home={home} pending={pending} populated={populated} />
    </Panel>
  );
}

function PendingGroup({
  group,
  defaultOpen,
}: {
  group: Group;
  defaultOpen: boolean;
}): ReactElement {
  const [open, setOpen] = useState(defaultOpen);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const panelId = useId();
  const urgent = group.items.some((item) => item.overdue);
  return (
    <div className={styles.pendingGroup} data-open={open || undefined}>
      <button
        type="button"
        className={styles.pendingToggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.pendingTitle}>{group.title}</span>
        <span className={styles.pendingCount} data-urgent={urgent || undefined}>
          {group.items.length}
        </span>
        <ChevronDown aria-hidden="true" className={`size-4 ${styles.pendingChevron}`} />
      </button>
      {open && (
        <div id={panelId}>
          <ul className={styles.pendingList}>
            {group.items.slice(0, visible).map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={styles.pendingItem}>
                  <span className="min-w-0 flex-1">
                    <strong>{item.name}</strong>
                    <span data-overdue={item.overdue || undefined}>{item.context}</span>
                  </span>
                  <span className={styles.pendingAction}>
                    {item.action}
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {group.items.length > visible && (
            <button
              type="button"
              className={styles.showMore}
              onClick={() => setVisible((count) => count + PAGE_SIZE)}
            >
              {copyPt.showMore} {Math.min(PAGE_SIZE, group.items.length - visible)} {copyPt.of}{" "}
              {group.items.length - visible}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PendingBody({
  home,
  pending,
  populated,
}: Pick<HomeState, "home" | "pending"> & {
  populated: ReturnType<typeof groups> | undefined;
}): ReactElement {
  if (home.isError || pending.isError)
    return (
      <Retry
        message={copyPt.unableToLoadToDos}
        retry={() => {
          if (home.isError) void home.refetch();
          if (pending.isError) void pending.refetch();
        }}
      />
    );
  if (!populated)
    return (
      <div className="grid gap-2" role="status" aria-busy="true" aria-label={copyPt.loadingToDos}>
        {[0, 1, 2].map((row) => (
          <InlineSkeleton key={row} className="h-12 w-full rounded-lg" />
        ))}
      </div>
    );
  if (populated.length === 0)
    return (
      <p className={styles.allClear}>
        <CheckCheck aria-hidden="true" className="size-5" />
        {copyPt.noPendingCircumstancesAtThisTime}
      </p>
    );
  return (
    <div className={styles.pendingGroups}>
      {populated.map((group, index) => (
        <PendingGroup key={group.id} group={group} defaultOpen={index === 0} />
      ))}
    </div>
  );
}
