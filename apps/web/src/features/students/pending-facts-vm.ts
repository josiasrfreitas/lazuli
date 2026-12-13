import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { BadgeVariant } from "@lazuli/ui";
import type { StudentPendingFacts, StudentPendingKind } from "@lazuli/validators";

import { EM_DASH, formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import {
  documentsTone,
  healthTone,
  occurrenceTone,
  renewalTone,
  tier,
  URGENCY_LIMITS,
  type UrgencyTier,
} from "~/lib/pending-urgency";

import type { ExtraColumnId } from "./pending-columns";

/**
 * Pending facts → cell content for the students table. Urgency tiers come from the shared
 * `~/lib/pending-urgency` module, the same cut-offs the home Pendências block uses, so both
 * screens rank a student the same way. Kinds without a tier (semester, placement, materials)
 * stay neutral instead of inventing one.
 */

/** Strongest to quietest; `plain` has no urgency meaning and `empty` has no data. */
export type UrgencyTone = UrgencyTier | "plain" | "empty";

export const TONE_BADGE: Record<UrgencyTone, BadgeVariant> = {
  critical: "destructive",
  attention: "warning",
  info: "info",
  calm: "neutral",
  plain: "neutral",
  empty: "neutral",
};

const TONE_ORDER: readonly UrgencyTone[] = ["critical", "attention", "info", "calm", "plain"];

export function strongest(tones: readonly UrgencyTone[]): UrgencyTone {
  return TONE_ORDER.find((tone) => tones.includes(tone)) ?? "empty";
}

const plural = (count: number, [one, many]: [string, string]): string =>
  `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;
const days = (count: number): string => plural(count, ["dia", "dias"]);

function ago(count: number): string {
  return count <= 0 ? copyPt.sinceToday2 : formatMessage(copyPt.formatAgo3, days(count));
}

function ahead(count: number): string {
  if (count === 0) return "hoje";
  return count > 0
    ? formatMessage(copyPt.formatIn2, days(count))
    : formatMessage(copyPt.formatAgo3, days(-count));
}

export const DOCUMENT_LABELS = {
  student: copyPt.identity,
  guardian: copyPt.guardian,
  residence: copyPt.residence,
  photo: copyPt.photo,
} as const;

export type PendingCellVm =
  | { kind: "text"; label: string; detail?: string; tone: UrgencyTone; numeric?: boolean }
  | { kind: "badges"; badges: { label: string; tone: UrgencyTone }[] };

const EMPTY: PendingCellVm = { kind: "text", label: EM_DASH, tone: "empty" };

type Facts = StudentPendingFacts;
type CellBuilder = (facts: Facts) => PendingCellVm;

function registration(kind: "class" | "contract"): CellBuilder {
  const limits = kind === "class" ? URGENCY_LIMITS.classWaiting : URGENCY_LIMITS.contractWaiting;
  return (facts) => {
    const fact = facts[kind];
    if (!fact) return EMPTY;
    return { kind: "text", label: ago(fact.waitingDays), tone: tier(fact.waitingDays, limits) };
  };
}

function registeredCell(facts: Facts): PendingCellVm {
  const fact = facts.class ?? facts.contract;
  return fact ? { kind: "text", label: formatDateOnlyBR(fact.registeredOn), tone: "plain" } : EMPTY;
}

/** Same words as the Formação de turmas board. */
const PLACEMENT_MODES = {
  ENTRY: copyPt.newEntry,
  CONTINUE: copyPt.maintainStage,
  ADVANCE: copyPt.stepStage,
  REPEAT: copyPt.repeatStage,
} as const;

function nextClassSemesterCell({ nextClass }: Facts): PendingCellVm {
  if (!nextClass) return EMPTY;
  const mode = PLACEMENT_MODES[nextClass.mode];
  return {
    kind: "text",
    label: nextClass.semesterName,
    detail: nextClass.stageName ? `${mode} · ${nextClass.stageName}` : mode,
    tone: "plain",
  };
}

function nextClassWaitingCell({ nextClass }: Facts): PendingCellVm {
  if (!nextClass) return EMPTY;
  return {
    kind: "text",
    label: ago(nextClass.waitingDays),
    detail: formatMessage(copyPt.formatIn2, formatDateOnlyBR(nextClass.recordedOn)),
    tone: tier(nextClass.waitingDays, URGENCY_LIMITS.classWaiting),
  };
}

function documentsCell({ documents }: Facts): PendingCellVm {
  if (!documents) return EMPTY;
  const tone = documentsTone(documents.missing.length);
  return {
    kind: "badges",
    badges: documents.missing.map((kind) => ({ label: DOCUMENT_LABELS[kind], tone })),
  };
}

function healthCell({ health }: Facts): PendingCellVm {
  if (!health) return EMPTY;
  const tone = healthTone(health);
  if (health.observing) {
    return {
      kind: "text",
      label: copyPt.inObservation,
      tone,
      ...(health.observeUntil
        ? { detail: formatMessage(copyPt.formatUntil2, formatDateOnlyBR(health.observeUntil)) }
        : {}),
    };
  }
  return {
    kind: "text",
    label: copyPt.under70,
    tone,
    ...(health.openedOn
      ? { detail: formatMessage(copyPt.formatSince3, formatDateOnlyBR(health.openedOn)) }
      : {}),
  };
}

function occurrencesCell({ occurrences }: Facts): PendingCellVm {
  if (!occurrences) return EMPTY;
  return {
    kind: "text",
    label: plural(occurrences.count, ["pendente", "pendentes"]),
    detail: plural(occurrences.openCount, ["aberta", "abertas"]),
    tone: occurrenceTone(occurrences),
  };
}

function occurrenceOldestCell({ occurrences }: Facts): PendingCellVm {
  if (!occurrences) return EMPTY;
  return {
    kind: "text",
    label: ago(occurrences.oldestDays),
    detail: occurrences.oldestOpen ? copyPt.openFeminine : copyPt.inFollowUp,
    tone: occurrenceTone(occurrences),
  };
}

function appointmentsCell({ appointments }: Facts): PendingCellVm {
  if (!appointments) return EMPTY;
  return {
    kind: "text",
    label: plural(appointments.count, [copyPt.noRecord, copyPt.noRecord]),
    tone: tier(appointments.oldestDays, URGENCY_LIMITS.appointments),
  };
}

function appointmentOldestCell({ appointments }: Facts): PendingCellVm {
  if (!appointments) return EMPTY;
  return {
    kind: "text",
    label: ago(appointments.oldestDays),
    detail: formatDateOnlyBR(appointments.oldestOn),
    tone: tier(appointments.oldestDays, URGENCY_LIMITS.appointments),
  };
}

function semesterPlanCell({ semester }: Facts): PendingCellVm {
  if (!semester) return EMPTY;
  return {
    kind: "text",
    label: semester.planName ?? copyPt.classToSet,
    detail: semester.semesterName,
    tone: semester.planName ? "plain" : "attention",
  };
}

function semesterEntryCell({ semester }: Facts): PendingCellVm {
  if (!semester) return EMPTY;
  return {
    kind: "text",
    label: formatDateOnlyBR(semester.entryOn),
    detail: ahead(semester.daysUntil),
    tone: "plain",
  };
}

function placementCell({ placement }: Facts): PendingCellVm {
  if (!placement) return EMPTY;
  if (placement.phase === "CORRECTION") {
    return {
      kind: "text",
      label: copyPt.fixTest,
      tone: "plain",
      ...(placement.receivedOn
        ? { detail: formatMessage(copyPt.formatReceived2, formatDateOnlyBR(placement.receivedOn)) }
        : {}),
    };
  }
  return placement.scheduledOn
    ? {
        kind: "text",
        label: copyPt.scheduledApplication,
        detail: formatDateOnlyBR(placement.scheduledOn),
        tone: "plain",
      }
    : { kind: "text", label: copyPt.scheduleApplication, tone: "plain" };
}

function allocationSinceCell({ allocation }: Facts): PendingCellVm {
  if (!allocation) return EMPTY;
  return {
    kind: "text",
    label: ago(allocation.waitingDays),
    detail: formatMessage(copyPt.formatSince3, formatDateOnlyBR(allocation.since)),
    tone: tier(allocation.waitingDays, URGENCY_LIMITS.classWaiting),
  };
}

function allocationReasonCell({ allocation }: Facts): PendingCellVm {
  if (!allocation) return EMPTY;
  return allocation.reason
    ? { kind: "text", label: allocation.reason, tone: "plain" }
    : { kind: "text", label: copyPt.searchCompatibleClass, tone: "plain" };
}

function materialsCell({ materials }: Facts): PendingCellVm {
  return materials ? { kind: "text", label: materials.book, tone: "plain" } : EMPTY;
}

function renewalCell({ renewals }: Facts): PendingCellVm {
  if (!renewals) return EMPTY;
  return {
    kind: "text",
    label: formatDateOnlyBR(renewals.endsOn),
    detail:
      renewals.daysLeft === 0
        ? copyPt.itEndsToday2
        : formatMessage(copyPt.formatIn2, days(renewals.daysLeft)),
    tone: renewalTone(renewals.daysLeft),
  };
}

function overdueBalanceCell({ overdue }: Facts): PendingCellVm {
  if (!overdue) return EMPTY;
  return {
    kind: "text",
    label: formatBRLFromCents(overdue.balanceCents),
    tone: tier(overdue.maxOverdueDays, URGENCY_LIMITS.overdue),
    numeric: true,
  };
}

function overdueDaysCell({ overdue }: Facts): PendingCellVm {
  if (!overdue) return EMPTY;
  return {
    kind: "text",
    label: days(overdue.maxOverdueDays),
    tone: tier(overdue.maxOverdueDays, URGENCY_LIMITS.overdue),
    numeric: true,
  };
}

function overdueInstallmentsCell({ overdue }: Facts): PendingCellVm {
  if (!overdue) return EMPTY;
  return { kind: "text", label: String(overdue.installmentCount), tone: "plain", numeric: true };
}

function onboardingWaitingCell(facts: Facts): PendingCellVm {
  const waiting = [facts.class, facts.contract].flatMap((fact) => (fact ? [fact.waitingDays] : []));
  if (waiting.length === 0) return EMPTY;
  const tones = [registration("class")(facts), registration("contract")(facts)].map((cell) =>
    cell.kind === "text" ? cell.tone : "empty",
  );
  return { kind: "text", label: ago(Math.max(...waiting)), tone: strongest(tones) };
}

function onboardingMissingCell(facts: Facts): PendingCellVm {
  const badges = [
    ...(facts.class
      ? [{ label: copyPt.class, tone: tier(facts.class.waitingDays, URGENCY_LIMITS.classWaiting) }]
      : []),
    ...(facts.contract
      ? [
          {
            label: copyPt.contract,
            tone: tier(facts.contract.waitingDays, URGENCY_LIMITS.contractWaiting),
          },
        ]
      : []),
  ];
  return badges.length === 0 ? EMPTY : { kind: "badges", badges };
}

type Chip = { label: string; tone: UrgencyTone };
type ChipBuilder = (facts: Facts) => Chip | null;

function registrationChip(kind: "class" | "contract", label: string): ChipBuilder {
  return (facts) => {
    const cell = registration(kind)(facts);
    return cell.kind === "text" && cell.tone !== "empty" ? { label, tone: cell.tone } : null;
  };
}

const CHIPS: Record<StudentPendingKind, ChipBuilder> = {
  class: registrationChip("class", copyPt.noClass),
  contract: registrationChip("contract", copyPt.noContract),
  documents: ({ documents }) =>
    documents
      ? {
          label: formatMessage(copyPt.formatAttachments, documents.missing.length),
          tone: documentsTone(documents.missing.length),
        }
      : null,
  health: ({ health }) =>
    health
      ? { label: formatMessage(copyPt.formatScore, health.score), tone: healthTone(health) }
      : null,
  occurrences: ({ occurrences }) =>
    occurrences
      ? {
          label: formatMessage(copyPt.formatIncidents, occurrences.count),
          tone: occurrenceTone(occurrences),
        }
      : null,
  appointments: ({ appointments }) =>
    appointments
      ? {
          label: formatMessage(copyPt.formatAppointments, appointments.count),
          tone: tier(appointments.oldestDays, URGENCY_LIMITS.appointments),
        }
      : null,
  semester: ({ semester }) =>
    semester
      ? {
          label: formatMessage(copyPt.formatEntry, formatDateOnlyBR(semester.entryOn)),
          tone: "plain",
        }
      : null,
  nextClass: ({ nextClass }) =>
    nextClass
      ? {
          label: copyPt.nextSemesterWithoutClass,
          tone: tier(nextClass.waitingDays, URGENCY_LIMITS.classWaiting),
        }
      : null,
  placement: ({ placement }) => (placement ? { label: copyPt.placementTest, tone: "plain" } : null),
  allocation: ({ allocation }) =>
    allocation
      ? { label: copyPt.placement, tone: tier(allocation.waitingDays, URGENCY_LIMITS.classWaiting) }
      : null,
  materials: ({ materials }) => (materials ? { label: copyPt.book, tone: "plain" } : null),
  renewals: ({ renewals }) =>
    renewals
      ? {
          label: formatMessage(copyPt.formatRenewsInD, renewals.daysLeft),
          tone: renewalTone(renewals.daysLeft),
        }
      : null,
  overdue: ({ overdue }) =>
    overdue
      ? {
          label: formatMessage(copyPt.formatDaysOverdue, overdue.maxOverdueDays),
          tone: tier(overdue.maxOverdueDays, URGENCY_LIMITS.overdue),
        }
      : null,
};

/** Short chip per kind for the "Pendências" column, toned by the kind's own tier. */
export function pendingChip(kind: StudentPendingKind, facts: Facts): Chip | null {
  return CHIPS[kind](facts);
}

function pendingsCell(facts: Facts, kinds: readonly StudentPendingKind[]): PendingCellVm {
  const badges = kinds.flatMap((kind) => {
    const chip = pendingChip(kind, facts);
    return chip ? [chip] : [];
  });
  return badges.length === 0 ? EMPTY : { kind: "badges", badges };
}

const CELLS: Record<Exclude<ExtraColumnId, "pendings">, CellBuilder> = {
  registered: registeredCell,
  classWaiting: registration("class"),
  contractWaiting: registration("contract"),
  documents: documentsCell,
  healthStatus: healthCell,
  occurrences: occurrencesCell,
  occurrenceOldest: occurrenceOldestCell,
  appointments: appointmentsCell,
  appointmentOldest: appointmentOldestCell,
  semesterPlan: semesterPlanCell,
  semesterEntry: semesterEntryCell,
  nextClassSemester: nextClassSemesterCell,
  nextClassWaiting: nextClassWaitingCell,
  placement: placementCell,
  allocationSince: allocationSinceCell,
  allocationReason: allocationReasonCell,
  materials: materialsCell,
  renewalEnd: renewalCell,
  overdueBalance: overdueBalanceCell,
  overdueDays: overdueDaysCell,
  overdueInstallments: overdueInstallmentsCell,
  onboardingWaiting: onboardingWaitingCell,
  onboardingMissing: onboardingMissingCell,
};

/** Missing facts (stale rows, or the student lacks this pending) render as an em dash. */
export function pendingCellVm(input: {
  column: ExtraColumnId;
  facts: Facts | undefined;
  kinds: readonly StudentPendingKind[];
}): PendingCellVm {
  const facts = input.facts ?? {};
  if (input.column === "pendings") return pendingsCell(facts, input.kinds);
  return CELLS[input.column](facts);
}
