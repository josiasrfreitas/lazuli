import { hasCapability, type Capability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";
import { strongestTier, type UrgencyTier } from "~/lib/pending-urgency";

import {
  PENDING_GROUPS,
  type PendingGroupId,
  type PendingRow,
} from "../admin-home/home-pending-rows";
import { needsAttention, pendingTotal, type PanelGroup } from "../inicio/pending-model";
import type { PendingState } from "../inicio/pending-panel";

/*
 * Laboratory scenario data for Pendências (clearly synthetic, labelled on screen). The groups a
 * profile gets follow the same capabilities `dashboard.pendingWork` applies on the server, so a
 * scenario never shows a profile a group it would not receive. Names are invented ("cenário").
 */

export type ScenarioKind = "normal" | "dense" | "sparse";

/** The capabilities each group needs, as `packages/api/src/dashboard/pending-work.ts` decides. */
const CONTRACTS: Capability = "contracts-receivables";
const GROUP_NEEDS: Partial<Record<PendingGroupId, readonly Capability[]>> = {
  overdue: [CONTRACTS, "revenue-totals"],
  contract: [CONTRACTS],
  renewals: [CONTRACTS],
  materials: [CONTRACTS],
  lessons: ["teacher-performance"],
};

export function groupAllowed(role: StaffRole, id: PendingGroupId): boolean {
  return (GROUP_NEEDS[id] ?? []).every((capability) => hasCapability(role, capability));
}

const NORMAL: Partial<Record<PendingGroupId, { count: number; tone: UrgencyTier }>> = {
  occurrences: { count: 4, tone: "attention" },
  health: { count: 7, tone: "info" },
  coverage: { count: 1, tone: "critical" },
  formation: { count: 2, tone: "attention" },
  lessons: { count: 5, tone: "attention" },
  renewals: { count: 9, tone: "info" },
  contract: { count: 10, tone: "info" },
  class: { count: 4, tone: "calm" },
  documents: { count: 12, tone: "calm" },
  placement: { count: 3, tone: "calm" },
  overdue: { count: 23, tone: "critical" },
};

const DENSE_TONES: readonly UrgencyTier[] = ["critical", "attention", "info", "calm"];
/** Dense groups cycle through the first three tones; their case rows step down to calm. */
const DENSE_GROUP_TONES = 3;
const LAST_TONE = 3;
/** A dense group holds 120 to 379 cases, spread deterministically by its position. */
const DENSE_BASE = 120;
const DENSE_STEP = 37;
const DENSE_SPREAD = 260;
/** Case rows a group shows before "more". */
const SHOWN_CASES = 4;

const CASE_NAMES = [
  "Maria Aparecida Figueiredo Nascimento (cenário)",
  "João Pedro Albuquerque de Vasconcelos (cenário)",
  "Turma TC3-SEG/QUA-19:00 (cenário)",
  "Ana Beatriz Cavalcanti Monteiro (cenário)",
];

/** Groups whose cases are classes, not people (they name a class code, as the server does). */
const CLASS_GROUPS: ReadonlySet<PendingGroupId> = new Set([
  "coverage",
  "formation",
  "planning",
  "lessons",
]);

const CLASS_NAMES = [
  "KIDS2-SEG/QUA-19:00 (cenário)",
  "TEENS5-TER/QUI-18:00 (cenário)",
  "BUSINESSENGLISH-SAB-09:00 (cenário)",
  "ADULTS3-SEG/QUA-20:00 (cenário)",
];

const FACTS: Readonly<Record<UrgencyTier, string>> = {
  critical: "Há 32 dias",
  attention: "Há 9 dias",
  info: "Há 3 dias",
  calm: "Hoje",
};

type GroupSeed = { id: PendingGroupId; count: number; tone: UrgencyTier };

function rows({ id, tone, count }: GroupSeed): PendingRow[] {
  const meta = PENDING_GROUPS.find((candidate) => candidate.id === id);
  const names = CLASS_GROUPS.has(id) ? CLASS_NAMES : CASE_NAMES;
  return names.slice(0, Math.min(SHOWN_CASES, count)).map((title, index) => {
    const rowTone = index === 0 ? tone : (DENSE_TONES[Math.min(LAST_TONE, index + 1)] ?? "calm");
    return {
      id: `${id}-${index}`,
      title,
      href: meta?.destination?.href ?? "/",
      fact: FACTS[rowTone],
      tone: rowTone,
    };
  });
}

function group(seed: GroupSeed): PanelGroup | null {
  const { id, count } = seed;
  const meta = PENDING_GROUPS.find((candidate) => candidate.id === id);
  if (!meta) return null;
  const caseRows = rows(seed);
  return {
    meta,
    count,
    hasMore: count > caseRows.length,
    tone: strongestTier(caseRows.map((row) => row.tone)),
    rows: caseRows,
  };
}

/** Every group a profile may see, with hundreds of cases, or a modest day, or nothing. */
export function scenarioGroups(kind: ScenarioKind, role: StaffRole): PanelGroup[] {
  if (kind === "sparse") return [];
  return PENDING_GROUPS.flatMap((meta, index) => {
    if (!groupAllowed(role, meta.id)) return [];
    if (kind === "dense") {
      const made = group({
        id: meta.id,
        count: DENSE_BASE + ((index * DENSE_STEP) % DENSE_SPREAD),
        tone: DENSE_TONES[index % DENSE_GROUP_TONES] ?? "info",
      });
      return made ? [made] : [];
    }
    const normal = NORMAL[meta.id];
    const made = normal ? group({ id: meta.id, ...normal }) : null;
    return made ? [made] : [];
  });
}

export function scenarioPending(kind: ScenarioKind, role: StaffRole): PendingState {
  const groups = scenarioGroups(kind, role);
  return {
    status: "ready",
    groups,
    total: pendingTotal(groups),
    attention: needsAttention(groups),
  };
}
