import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { BusinessData } from "./home-metrics";
import type { HomeData, HomeGroup, HomeItem } from "./home-parts";

export type PendingWork = {
  id: string;
  title: string;
  count: number;
  context: string;
  href: string;
  destination: string;
  score: number;
};

const DAY_MS = 86_400_000;
const STUDENT_DESTINATION = copyPt.students;
const ACTIVE_STUDENTS_URL = "/alunos?status=ativos";
const LINKED_GROUPS = new Set<HomeGroup["kind"]>([
  "semester",
  "nextClass",
  "occurrences",
  "health",
  "planning",
]);
const AGED_DAYS = 7;
const RECENT_SCORE = 4;
const URGENT_SCORE = 7;
const PROLONGED_SCORE = 8;
const ORDINARY_OVERDUE_SCORE = 6;
const shortDate = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const number = (value: number): string => value.toLocaleString("pt-BR");
const dateLabel = (date: string): string =>
  shortDate.format(new Date(`${date}T12:00:00Z`)).replace(" de ", " ");

// Scores from the admin interview. Volume never raises a group's priority.
const GROUPS: Record<
  HomeGroup["kind"],
  Pick<PendingWork, "title" | "score" | "href" | "destination">
> = {
  health: {
    title: copyPt.lowScore,
    score: 7,
    href: "/alunos",
    destination: copyPt.studentOverview,
  },
  occurrences: {
    title: copyPt.pendingIncidents,
    score: 7,
    href: "/alunos",
    destination: copyPt.monitoring,
  },
  coverage: {
    title: copyPt.classesWithoutATeacher,
    score: 7,
    href: "/turmas",
    destination: copyPt.classes,
  },
  planning: {
    title: copyPt.planningToReview2,
    score: 4,
    href: "/turmas",
    destination: copyPt.classPlanning,
  },
  lessons: {
    title: copyPt.lessonsWithoutRegistration,
    score: 4,
    href: "/aulas",
    destination: copyPt.schedule,
  },
  appointments: {
    title: copyPt.unrecordedServices,
    score: 4,
    href: "/atendimentos",
    destination: copyPt.services,
  },
  placement: {
    title: copyPt.pendingLevels,
    score: 5,
    href: "/interessados",
    destination: copyPt.prospects,
  },
  allocation: {
    title: copyPt.interestedWithoutAClass,
    score: 4,
    href: "/interessados",
    destination: copyPt.prospects,
  },
  students: {
    title: copyPt.newStudentsWaitingForClass,
    score: 4,
    href: ACTIVE_STUDENTS_URL,
    destination: STUDENT_DESTINATION,
  },
  documents: {
    title: copyPt.studentWithMissingOrIncompleteEnrollmentAttachments,
    score: 4,
    href: ACTIVE_STUDENTS_URL,
    destination: STUDENT_DESTINATION,
  },
  contracts: {
    title: copyPt.studentsWithoutAContract,
    score: 7,
    href: ACTIVE_STUDENTS_URL,
    destination: STUDENT_DESTINATION,
  },
  materials: {
    title: copyPt.nextBooksToPurchase,
    score: 5,
    href: "/contratos?acompanhamento=rematriculas-e-materiais",
    destination: copyPt.contracts,
  },
  renewals: {
    title: copyPt.contractsToBeRenewed,
    score: 5,
    href: "/contratos",
    destination: copyPt.contracts,
  },
  semester: {
    title: copyPt.classEntriesToConfirm,
    score: 5,
    href: "/turmas/formacao",
    destination: copyPt.classSetup,
  },
  nextClass: {
    title: copyPt.noClassNextSemester,
    score: 5,
    href: "/turmas/formacao",
    destination: copyPt.classSetup,
  },
};

function groupWork(group: HomeGroup, data: HomeData): PendingWork {
  const recordGroup = group.kind === "lessons" || group.kind === "appointments";
  const history = recentHistory(group, recordGroup);
  const item = selectItem(group, history);
  const work: PendingWork = {
    ...GROUPS[group.kind],
    id: group.kind,
    count: group.total + history,
    context: initialContext(group, item),
  };
  if (recordGroup) return recordWork(work, { kind: group.kind, item, history, today: data.today });
  if (coverageDeparture(group, item) && item) {
    work.context = `${item.title} · ${item.detail}`;
    if (item.action.kind === "link") work.href = item.action.href;
    return work;
  }
  work.context = groupContext(group.kind, item);
  if (LINKED_GROUPS.has(group.kind) && item?.action.kind === "link") work.href = item.action.href;
  return work;
}

function coverageDeparture(group: HomeGroup, item: HomeItem | undefined): boolean {
  return group.kind === "coverage" && item?.timing?.kind === "departure";
}

function recentHistory(group: HomeGroup, recordGroup: boolean): number {
  if (!recordGroup || group.period !== "recent") return 0;
  return group.historyTotal ?? 0;
}

function initialContext(group: HomeGroup, item: HomeItem | undefined): string {
  return item?.title ?? group.description;
}

function selectItem(group: HomeGroup, history: number): HomeItem | undefined {
  if (history > 0) return group.historyItem ?? group.items[0];
  return group.items[0];
}

function recordWork(
  work: PendingWork,
  {
    kind,
    item,
    history,
    today,
  }: {
    kind: HomeGroup["kind"];
    item: HomeItem | undefined;
    history: number;
    today: string;
  },
): PendingWork {
  const age = item?.date ? Math.round((Date.parse(today) - Date.parse(item.date)) / DAY_MS) : 0;
  work.score = history > 0 || age >= AGED_DAYS ? URGENT_SCORE : RECENT_SCORE;
  work.context = recordContext(history, item);
  if (kind === "lessons" && item?.date) work.href = `/aulas?dia=${item.date}&visao=dia`;
  return work;
}

function recordContext(history: number, item: HomeItem | undefined): string {
  if (history > 0) return formatMessage(copyPt.formatFor7DaysOrMore, number(history));
  if (item?.date) return formatMessage(copyPt.formatSince2, dateLabel(item.date));
  return copyPt.meetingsClosed;
}

function groupContext(kind: HomeGroup["kind"], item: HomeItem | undefined): string {
  const staticContext: Partial<Record<HomeGroup["kind"], string>> = {
    contracts: copyPt.firstContractNotYetCreated,
    students: copyPt.firstClassNotYetDefined,
    documents: copyPt.attachmentsToTheRegisterToBeCompleted,
    allocation: copyPt.waitingForACompatibleClass,
    nextClass: copyPt.classOfNextSemesterToChoose,
  };
  if (staticContext[kind]) return staticContext[kind];
  if (kind === "placement")
    return datedContext(item, {
      prefix: copyPt.oldestTest,
      fallback: copyPt.pendingApplicationOrCorrection,
    });
  if (kind === "renewals")
    return datedContext(item, {
      prefix: copyPt.nextDueDate,
      fallback: copyPt.theyDueInTheNext60Days,
    });
  if (kind === "semester")
    return datedContext(item, {
      prefix: copyPt.firstEntry,
      fallback: copyPt.proposalsAwaitingConfirmation,
    });
  return item?.title ?? "";
}

function datedContext(
  item: HomeItem | undefined,
  { prefix, fallback }: { prefix: string; fallback: string },
): string {
  return item?.date ? `${prefix}: ${dateLabel(item.date)}` : fallback;
}

export function pendingWork(data: HomeData, business?: BusinessData): PendingWork[] {
  const work = data.groups.map((group) => groupWork(group, data));
  if (data.canViewFinance && business) {
    const total = business.aging.reduce((count, bucket) => count + bucket.count, 0);
    const prolonged = business.aging.slice(1).reduce((count, bucket) => count + bucket.count, 0);
    work.push({
      id: "overdue",
      title: copyPt.overdueInstallments2,
      count: total,
      context:
        prolonged > 0
          ? formatMessage(copyPt.formatMoreThan30DaysOverdue, number(prolonged))
          : copyPt.overdueUpTo30Days,
      score: prolonged > 0 ? PROLONGED_SCORE : ORDINARY_OVERDUE_SCORE,
      href: "/recebiveis?status=vencidas",
      destination: copyPt.receivables,
    });
  }
  return work
    .filter((item) => item.count > 0 && item.score > 0)
    .toSorted((first, second) => second.score - first.score);
}
