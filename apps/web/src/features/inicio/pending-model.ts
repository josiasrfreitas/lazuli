import type { RouterOutputs } from "@lazuli/api";
import { strongestTier, URGENCY_TONES, type UrgencyTier } from "~/lib/pending-urgency";

import { GROUP_OF_KIND } from "../admin-home/home-pending-groups";
import type { HomeGroup } from "../admin-home/home-parts";
import {
  formationRow,
  homeItemRow,
  lessonRow,
  overdueRow,
  PENDING_GROUPS,
  type PendingGroupId,
  type PendingGroupMeta,
  type PendingRow,
} from "../admin-home/home-pending-rows";

/*
 * The Pendências panel of the Início (issue #365) over `dashboard.pendingWork`. The server returns
 * only the groups the person's capabilities allow, each with its count, up to four cases and
 * whether there are more. This maps them onto the current Início's catalog: the same titles,
 * icons, order, case lines and destinations (`admin-home/home-pending-rows.ts`), so a case leads
 * where it already leads from `/`.
 */

export type PendingWorkGroup = RouterOutputs["dashboard"]["pendingWork"][number];

export type PanelGroup = {
  meta: PendingGroupMeta;
  count: number;
  /** The server holds more cases than the preview: the destination lists them all. */
  hasMore: boolean;
  /** The strongest level among the cases shown; gold marks only `critical` and `attention`. */
  tone: UrgencyTier;
  rows: PendingRow[];
};

function groupId(group: PendingWorkGroup): PendingGroupId {
  if (group.key === "formation" || group.key === "overdue") return group.key;
  return GROUP_OF_KIND[group.key];
}

export function failedGroupLabels(groups: readonly PendingWorkGroup[]): string[] {
  const failed = new Set(groups.filter((group) => group.failed).map((group) => groupId(group)));
  return PENDING_GROUPS.filter((meta) => failed.has(meta.id)).map((meta) => meta.title);
}

function rowsOf(group: PendingWorkGroup, today: string): PendingRow[] {
  switch (group.key) {
    case "overdue": {
      return group.items.map((contract) => overdueRow(contract));
    }
    case "formation": {
      return group.items.map((plan) => formationRow(plan, plan.semesterId));
    }
    case "lessons": {
      return group.items.map((lesson) => lessonRow(lesson, lesson.teacherName));
    }
    default: {
      const kind: HomeGroup["kind"] = group.key;
      return group.items.flatMap((item) => homeItemRow(kind, { item, today }) ?? []);
    }
  }
}

/** Where "see all" leads: the formation board opens on the semester at risk, as on `/`. */
function metaOf(group: PendingWorkGroup, meta: PendingGroupMeta): PendingGroupMeta {
  if (group.key !== "formation") return meta;
  const semesterId = group.items[0]?.semesterId;
  if (!semesterId) return meta;
  return {
    ...meta,
    destination: { ...meta.destination, href: `/turmas/formacao?semestre=${semesterId}` },
  };
}

/** The groups with at least one case, in the current Início's fixed order. */
export function panelGroups(groups: readonly PendingWorkGroup[], today: string): PanelGroup[] {
  const byId = new Map(groups.map((group) => [groupId(group), group]));
  return PENDING_GROUPS.flatMap((meta) => {
    const group = byId.get(meta.id);
    if (!group || group.count === 0) return [];
    const rows = rowsOf(group, today);
    return [
      {
        meta: metaOf(group, meta),
        count: group.count,
        hasMore: group.hasMore,
        tone: strongestTier(rows.map((row) => row.tone)),
        rows,
      },
    ];
  });
}

/** 0 critical, 1 attention, 2 info, 3 calm: the order urgency puts groups in. */
export function urgencyOf(group: Pick<PanelGroup, "tone">): number {
  return URGENCY_TONES.indexOf(group.tone);
}

/** Groups by urgency (critical first), then in the catalog's fixed order. */
export function byUrgency<T extends Pick<PanelGroup, "tone">>(groups: readonly T[]): T[] {
  return groups
    .map((group, index) => ({ group, index }))
    .toSorted(
      (left, right) => urgencyOf(left.group) - urgencyOf(right.group) || left.index - right.index,
    )
    .map(({ group }) => group);
}

/**
 * The line under a group's title: its most pressing case in a few words ("E1-TER/QUI-20:00 ·
 * Abaixo do mínimo"), so the list says what is waiting without opening each group.
 */
export function groupFact(group: Pick<PanelGroup, "rows">): string {
  const first = byUrgency(group.rows)[0];
  if (!first) return "";
  return `${first.title} · ${first.amount ?? first.fact}`;
}

/** How many groups need attention now (critical or attention). */
export function attentionCount(groups: readonly Pick<PanelGroup, "tone">[]): number {
  return groups.filter((group) => group.tone === "critical" || group.tone === "attention").length;
}

/** The number on the Pendências button: every case of every group the person may see. */
export function pendingTotal(groups: readonly Pick<PanelGroup, "count">[]): number {
  return groups.reduce((sum, group) => sum + group.count, 0);
}

/** Whether something needs attention now: the gold dot on the button. */
export function needsAttention(groups: readonly Pick<PanelGroup, "tone">[]): boolean {
  return groups.some((group) => group.tone === "critical" || group.tone === "attention");
}
