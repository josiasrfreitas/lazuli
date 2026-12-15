import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { RouterOutputs } from "@lazuli/api";
import { formatBRLFromCents } from "~/lib/format";
import {
  departureTone,
  documentsTone,
  healthTone,
  occurrenceTone,
  renewalTone,
  tier,
  URGENCY_LIMITS,
  type TierBounds,
  type UrgencyTier,
} from "~/lib/pending-urgency";
import type { HomeGroup, HomeItem } from "./home-parts";
import { departureDayLabel } from "./home-work-model";

/**
 * Pure pieces of the Início's Pendências: the group catalog (title and destination) and the
 * mapping of every API record onto one calm case line.
 */

export type PendingGroupId =
  | "overdue"
  | "occurrences"
  | "health"
  | "coverage"
  | "formation"
  | "planning"
  | "lessons"
  | "appointments"
  | "renewals"
  | "contract"
  | "materials"
  | "class"
  | "documents"
  | "nextClass"
  | "semester"
  | "placement"
  | "allocation";

export type PendingRow = {
  id: string;
  title: string;
  href: string;
  /** The operational fact that decides the next step, such as days overdue. */
  fact: string;
  tone: UrgencyTier;
  detail?: string;
  amount?: string;
};

export type PendingGroupMeta = {
  id: PendingGroupId;
  title: string;
  destination: { href: string; label: string };
};

type OverdueContract = RouterOutputs["dashboard"]["overdueContracts"][number];
type Lesson = RouterOutputs["dashboard"]["pendingLessonPage"]["lessons"][number];
type FormationPlan = RouterOutputs["semesterOrganization"]["detail"]["plans"][number];

const DAY_MS = 86_400_000;
const students = (filter: string, label: string): PendingGroupMeta["destination"] => ({
  href: `/alunos?pendencias=${filter}`,
  label,
});

/** Display order is fixed so a group is always found in the same place. */
export const PENDING_GROUPS: readonly PendingGroupMeta[] = [
  {
    id: "overdue",
    title: copyPt.overdueInstallments2,
    destination: students("overdue", copyPt.studentsWithLateInstallments),
  },
  {
    id: "occurrences",
    title: copyPt.pendingIncidents,
    destination: students("occurrences", copyPt.studentsWithOutstandingIncidents),
  },
  {
    id: "health",
    title: copyPt.lowScore,
    destination: students("health", copyPt.studentsWithLowScore),
  },
  {
    id: "coverage",
    title: copyPt.classesWithoutATeacher,
    destination: { href: "/turmas", label: copyPt.classes2 },
  },
  {
    id: "formation",
    title: copyPt.classesAtRisk,
    destination: { href: "/turmas/formacao", label: copyPt.classFormation },
  },
  {
    id: "planning",
    title: copyPt.planningToReview2,
    destination: { href: "/turmas", label: copyPt.classes2 },
  },
  {
    id: "lessons",
    title: copyPt.lessonsWithoutRegistration,
    destination: { href: "/aulas", label: copyPt.scheduleOfLessons },
  },
  {
    id: "appointments",
    title: copyPt.unrecordedServices,
    destination: students("appointments", copyPt.studentsWithUnregisteredAppointment),
  },
  {
    id: "renewals",
    title: copyPt.contractsToBeRenewed,
    destination: students("renewals", copyPt.studentsWithContractsToBeRenewed),
  },
  {
    id: "contract",
    title: copyPt.contractsToCreate,
    destination: students("contract", copyPt.studentsWithoutAContract2),
  },
  {
    id: "materials",
    title: copyPt.nextBooksToPurchase,
    destination: students("materials", copyPt.studentsWithBookToAcquire),
  },
  {
    id: "class",
    title: copyPt.studentsWithoutAClass,
    destination: students("class", copyPt.studentsWithoutAClass2),
  },
  {
    id: "documents",
    title: copyPt.incompleteRegistrationAttachments,
    destination: students("documents", copyPt.studentsWithIncompleteAttachments),
  },
  {
    id: "nextClass",
    title: copyPt.noClassNextSemester,
    destination: students("nextClass", copyPt.studentsWithoutAClassNextSemester),
  },
  {
    id: "semester",
    title: copyPt.classEntriesUnconfirmed,
    destination: students("semester", copyPt.studentsWithUnconfirmedEntry),
  },
  {
    id: "placement",
    title: copyPt.pendingLevels,
    destination: students("placement", copyPt.studentsWithPendingPlacementTest),
  },
  {
    id: "allocation",
    title: copyPt.interestedInWaitingClass,
    destination: students("allocation", copyPt.studentsAwaitingAllocation),
  },
];

const plural = (count: number, [one, many]: readonly [string, string]): string =>
  `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;
const days = (count: number): string => plural(count, ["dia", "dias"]);
const since = (count: number): string =>
  count <= 0 ? copyPt.sinceToday : formatMessage(copyPt.formatAgo, days(count));
const shortDate = (date: string): string => date.split("-").toReversed().slice(0, 2).join("/");
const money = (cents: number): string => formatBRLFromCents(cents);

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
}

const link = (item: HomeItem): string | null =>
  item.action.kind === "link" ? item.action.href : null;

const DOCUMENT_LABELS = {
  student: copyPt.studentIdentityShort,
  guardian: copyPt.guardian,
  residence: copyPt.residence,
  photo: copyPt.photo,
} as const;

type RowInput = { item: HomeItem; today: string };
type RowBuilder = (input: RowInput) => PendingRow | null;

function waitingRow(limits: TierBounds, href: (item: HomeItem) => string): RowBuilder {
  return ({ item, today }) => {
    const age = item.date ? Math.max(0, daysBetween(item.date, today)) : null;
    return {
      id: item.id,
      title: item.title,
      href: href(item),
      fact: age === null ? copyPt.waiting : since(age),
      tone: age === null ? "calm" : tier(age, limits),
      ...(item.date
        ? { detail: formatMessage(copyPt.formatRegisteredOn, shortDate(item.date)) }
        : {}),
    };
  };
}

function occurrenceRow({ item, today }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  const [status = "", subject = ""] = item.detail.split(" · ");
  const age = item.date ? Math.max(0, daysBetween(item.date, today)) : 0;
  const open = status === "Aberta";
  return {
    id: item.id,
    title: item.title,
    href,
    fact: `${open ? copyPt.openFeminine : copyPt.track2} · ${since(age).toLowerCase()}`,
    tone: occurrenceTone({ oldestOpen: open, oldestDays: age }),
    detail: subject,
  };
}

const MAX_SCORE = 100;

function healthRow({ item }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  const score = Number(/Score (\d+)/u.exec(item.detail)?.[1] ?? MAX_SCORE);
  const observing = item.detail.includes("observação");
  return {
    id: item.id,
    title: item.title,
    href,
    fact: observing
      ? formatMessage(copyPt.formatScoreNote, score)
      : formatMessage(copyPt.formatScore, score),
    tone: healthTone({ score, observing }),
    detail:
      observing && item.date
        ? formatMessage(copyPt.formatUnderObservationUntil, shortDate(item.date))
        : copyPt.under70,
  };
}

function coverageRow({ item, today }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  const departure = item.timing?.kind === "departure" ? item.timing.date : null;
  return {
    id: item.id,
    title: item.title,
    href,
    fact: departure ? departureDayLabel(today, departure) : copyPt.noTeacher,
    tone: departureTone(departure ? daysBetween(today, departure) : null),
    detail: item.detail,
  };
}

function planningFact(detail: string): string {
  const outside = /(\d+) ite/u.exec(detail)?.[1];
  if (outside) return plural(Number(outside), [copyPt.itemOut, copyPt.itemsOut]);
  return detail.startsWith("Programação não importada") ? copyPt.noSchedule : copyPt.reviewing;
}

function planningRow({ item }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  return {
    id: item.id,
    title: item.title,
    href,
    fact: planningFact(item.detail),
    tone: "info",
    detail: item.detail,
  };
}

function appointmentFact(age: number | null): string {
  if (age === null) return copyPt.noLog;
  return age === 0 ? copyPt.today : formatMessage(copyPt.formatAgo, days(age));
}

function appointmentRow({ item, today }: RowInput): PendingRow | null {
  if (item.action.kind !== "appointment" || !item.action.studentId) return null;
  const age = item.ageDays ?? (item.date ? Math.max(0, daysBetween(item.date, today)) : null);
  return {
    id: item.id,
    title: item.title,
    href: `/alunos/${item.action.studentId}?secao=pedagogico&atendimento=${item.id}&voltar=%2F`,
    fact: appointmentFact(age),
    tone: age === null ? "calm" : tier(age, URGENCY_LIMITS.appointments),
    ...(item.date ? { detail: `${shortDate(item.date)} · ${item.detail.split(" · ")[0]}` } : {}),
  };
}

function renewalFact(left: number | null): string {
  if (left === null) return copyPt.renewal;
  return left === 0 ? copyPt.itEndsToday : formatMessage(copyPt.formatIn, days(left));
}

function renewalRow({ item, today }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  const left = item.date ? Math.max(0, daysBetween(today, item.date)) : null;
  return {
    id: item.id,
    title: item.title,
    href,
    fact: renewalFact(left),
    tone: left === null ? "calm" : renewalTone(left),
    ...(item.date ? { detail: formatMessage(copyPt.formatEnd, shortDate(item.date)) } : {}),
  };
}

function documentRow({ item }: RowInput): PendingRow {
  const missing = item.missingDocuments ?? [];
  return {
    id: item.id,
    title: item.title,
    href: `/alunos/${item.id}?secao=cadastro`,
    fact: formatMessage(copyPt.formatNo, plural(missing.length, ["anexo", "anexos"])),
    tone: documentsTone(missing.length),
    detail: `Faltam: ${missing.map((kind) => DOCUMENT_LABELS[kind]).join(", ")}`,
  };
}

function plainRow(fact: (item: HomeItem) => string, href?: (item: HomeItem) => string): RowBuilder {
  return ({ item }) => {
    const target = href ? href(item) : link(item);
    if (!target) return null;
    return {
      id: item.id,
      title: item.title,
      href: target,
      fact: fact(item),
      tone: "calm",
      detail: item.detail,
    };
  };
}

/** Placement recorded without a class: the wait since it was recorded sets the tier. */
function nextClassRow({ item, today }: RowInput): PendingRow | null {
  const href = link(item);
  const age = item.date ? Math.max(0, daysBetween(item.date, today)) : 0;
  const fact =
    age === 0 ? copyPt.todayIndicated : formatMessage(copyPt.formatReferredAgo, days(age));
  const tone = tier(age, URGENCY_LIMITS.classWaiting);
  return href ? { id: item.id, title: item.title, href, fact, tone, detail: item.detail } : null;
}

function placementFact(item: HomeItem): string {
  if (item.placementPhase === "CORRECTION") return copyPt.fixTest;
  return item.date
    ? formatMessage(copyPt.formatApplication, shortDate(item.date))
    : copyPt.toSchedule;
}

const ROWS: Record<HomeGroup["kind"], RowBuilder> = {
  occurrences: occurrenceRow,
  health: healthRow,
  coverage: coverageRow,
  planning: planningRow,
  // Lessons arrive per teacher through `pendingLessonPage`; see `lessonRow`.
  lessons: () => null,
  appointments: appointmentRow,
  renewals: renewalRow,
  contracts: waitingRow(
    URGENCY_LIMITS.contractWaiting,
    (item) => `/alunos/${item.id}?criarContrato=1&voltar=%2F`,
  ),
  students: waitingRow(URGENCY_LIMITS.classWaiting, (item) => `/alunos/${item.id}?voltar=%2F`),
  documents: documentRow,
  materials: plainRow(
    (item) => item.detail,
    (item) => `/alunos/${item.id}?secao=financeiro&material=1`,
  ),
  semester: plainRow((item) =>
    item.date ? formatMessage(copyPt.formatEntry, shortDate(item.date)) : copyPt.entryToBeDefined,
  ),
  nextClass: nextClassRow,
  placement: plainRow(placementFact),
  allocation: ({ item, today }) => {
    const href = link(item);
    if (!href) return null;
    const row = waitingRow(URGENCY_LIMITS.classWaiting, () => href)({ item, today });
    return row && { ...row, detail: item.detail };
  },
};

export function homeItemRow(kind: HomeGroup["kind"], input: RowInput): PendingRow | null {
  return ROWS[kind](input);
}

export function overdueRow(contract: OverdueContract): PendingRow {
  return {
    id: contract.contractId,
    title: contract.studentName,
    href: `/alunos/${contract.studentId}?secao=financeiro&voltar=%2F`,
    fact: days(contract.overdueDays),
    tone: tier(contract.overdueDays, URGENCY_LIMITS.overdue),
    detail: plural(contract.installmentCount, [
      copyPt.installmentOverdue,
      copyPt.overdueInstallments,
    ]),
    amount: money(contract.balanceCents),
  };
}

const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });

export function lessonRow(lesson: Lesson, teacherName: string): PendingRow {
  const day = weekday.format(new Date(`${lesson.date}T12:00:00Z`)).replace(".", "");
  return {
    id: lesson.id,
    title: `${teacherName} · ${day} ${shortDate(lesson.date)} · ${lesson.className}`,
    href: `/turmas/${lesson.classId}?secao=aulas&aula=${lesson.id}&voltar=%2F`,
    fact:
      lesson.ageDays === 0 ? copyPt.today : formatMessage(copyPt.formatAgo, days(lesson.ageDays)),
    tone: tier(lesson.ageDays, URGENCY_LIMITS.lessons),
    detail: formatMessage(copyPt.formatNo2, lesson.startTime, lesson.missing.join(" e ")),
  };
}

export function formationRow(
  plan: Pick<FormationPlan, "id" | "name">,
  semesterId: string,
): PendingRow {
  return {
    id: plan.id,
    title: plan.name,
    href: `/turmas/formacao?semestre=${semesterId}&turma=${plan.id}`,
    fact: copyPt.belowTheMinimum,
    tone: "info",
    detail: copyPt.studentsExpectedBelowTheMinimum,
  };
}
