"use client";

import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type ReactElement } from "react";

import motion from "../catalog-blocks/motion.module.css";
import { useTweenedNumber } from "../catalog-blocks/use-motion";
import type { PendingGroupId, PendingRow } from "../admin-home/home-pending-rows";
import { orderGroups, type HomePreferences } from "./home/preferences";
import { useFlip } from "./home/use-flip";
import { attentionCount, groupFact, urgencyOf, type PanelGroup } from "./pending-model";
import styles from "./inicio.module.css";

/*
 * The Pendências groups, as composition A's workshop draws them (`inicio-workshop/pending`): a line
 * per group with its title, its most pressing case in words and its count in the tone of its level,
 * a gold stripe only when it needs attention now. The real page adds what the workshop could not:
 * a group opens in place on its first cases, each leading where `/` leads; the person's order and
 * folded groups (personalization) apply; with hundreds of cases the counts stay one tabular number.
 */

export type GroupEditing = {
  onMove: (id: PendingGroupId, delta: number) => void;
  onToggle: (id: PendingGroupId) => void;
};

export function Count({ value }: { value: number }): ReactElement {
  const shown = useTweenedNumber(value);
  return <>{Math.round(shown).toLocaleString("pt-BR")}</>;
}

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

function GroupEditControls({
  group,
  editing,
  first,
  last,
  collapsed,
}: {
  group: PanelGroup;
  editing: GroupEditing;
  first: boolean;
  last: boolean;
  collapsed: boolean;
}): ReactElement {
  return (
    <span aria-label={group.meta.title} className={cn(styles.groupEdit, motion.fade)} role="group">
      <Button
        aria-label={copyPt.inicioMoveUp}
        disabled={first || collapsed}
        onClick={() => editing.onMove(group.meta.id, -1)}
        size="icon-sm"
        variant="ghost"
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        aria-label={copyPt.inicioMoveDown}
        disabled={last || collapsed}
        onClick={() => editing.onMove(group.meta.id, 1)}
        size="icon-sm"
        variant="ghost"
      >
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button
        aria-label={collapsed ? copyPt.inicioShowGroup : copyPt.inicioFoldGroup}
        aria-pressed={collapsed}
        onClick={() => editing.onToggle(group.meta.id)}
        size="icon-sm"
        variant="ghost"
      >
        {collapsed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </span>
  );
}

export function GroupItem({
  group,
  editing,
  first = false,
  last = false,
  collapsed = false,
  startOpen = false,
}: {
  group: PanelGroup;
  editing?: GroupEditing | null | undefined;
  first?: boolean;
  last?: boolean;
  collapsed?: boolean;
  /** Opens on its cases from the start (the working desk opens the most urgent ones). */
  startOpen?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(startOpen);
  const regionId = useId();
  const more = group.count - group.rows.length;
  const expanded = open && !editing;
  return (
    <li className={styles.group} data-flip-key={group.meta.id} data-tone={group.tone}>
      <div className={styles.groupRow}>
        <button
          aria-controls={regionId}
          aria-expanded={expanded}
          className={styles.groupButton}
          disabled={Boolean(editing)}
          onClick={() => setOpen((current) => !current)}
          type="button"
        >
          <span className={styles.groupTitle}>{group.meta.title}</span>
          <span className={styles.groupCount}>
            <Count value={group.count} />
          </span>
          <span className={styles.groupFact}>{groupFact(group)}</span>
          {editing ? null : (
            <ChevronDown aria-hidden="true" className={cn(styles.chevron, motion.chevron)} />
          )}
        </button>
        {editing ? (
          <GroupEditControls
            collapsed={collapsed}
            editing={editing}
            first={first}
            group={group}
            last={last}
          />
        ) : null}
      </div>
      <div className={motion.expand} data-open={expanded} id={regionId} inert={!expanded}>
        <div>
          <ul aria-label={group.meta.title} className={styles.cases}>
            {group.rows.map((row) => (
              <CaseLine key={row.id} row={row} />
            ))}
          </ul>
          <Link className={styles.seeAll} href={group.meta.destination.href}>
            <span>
              {group.hasMore && more > 0
                ? formatMessage(copyPt.inicioPendingMore, more.toLocaleString("pt-BR"))
                : copyPt.inicioPendingSeeAll}
            </span>{" "}
            <span>{group.meta.destination.label}</span>
          </Link>
        </div>
      </div>
    </li>
  );
}

type Ordered = PanelGroup & { id: PendingGroupId; urgency: number };

/** The groups in the person's order: brought-up first, then by urgency; folded ones apart. */
export function arrangeGroups(
  groups: readonly PanelGroup[],
  preferences: Pick<HomePreferences, "pendingOrder" | "pendingCollapsed"> | undefined,
): { shown: PanelGroup[]; folded: PanelGroup[] } {
  const ordered = orderGroups<Ordered>(
    groups.map((group) => ({ ...group, id: group.meta.id, urgency: urgencyOf(group) })),
    preferences ?? { pendingOrder: [], pendingCollapsed: [] },
  );
  const folded = new Set(preferences?.pendingCollapsed ?? []);
  return {
    shown: ordered.filter((group) => !folded.has(group.meta.id)),
    folded: ordered.filter((group) => folded.has(group.meta.id)),
  };
}

export function GroupList({
  groups,
  preferences,
  editing,
  openFirst = 0,
  limit,
}: {
  groups: readonly PanelGroup[];
  preferences?: Pick<HomePreferences, "pendingOrder" | "pendingCollapsed"> | undefined;
  editing?: GroupEditing | null | undefined;
  /** How many of the first groups start open on their cases. */
  openFirst?: number;
  /** Shows at most this many groups (a digest); the rest are behind the Pendências panel. */
  limit?: number | undefined;
}): ReactElement {
  const list = useRef<HTMLUListElement>(null);
  const [foldedOpen, setFoldedOpen] = useState(false);
  const { shown, folded } = arrangeGroups(groups, preferences);
  const visible = limit === undefined ? shown : shown.slice(0, limit);
  const all = editing ? [...shown, ...folded] : visible;
  useFlip(list, all.map((group) => group.meta.id).join("|"));
  return (
    <div className="grid gap-1">
      <ul aria-label={copyPt.toDoGroups} className={cn(styles.groups, motion.stagger)} ref={list}>
        {all.map((group, index) => (
          <GroupItem
            collapsed={folded.includes(group)}
            editing={editing}
            first={index === 0}
            group={group}
            key={group.meta.id}
            last={index === shown.length - 1}
            startOpen={index < openFirst}
          />
        ))}
      </ul>
      {!editing && limit === undefined && folded.length > 0 ? (
        <div className="grid gap-1">
          <button
            aria-expanded={foldedOpen}
            className={styles.foldedToggle}
            onClick={() => setFoldedOpen((current) => !current)}
            type="button"
          >
            <ChevronDown aria-hidden="true" className={cn(styles.chevron, motion.chevron)} />
            {formatMessage(copyPt.inicioFoldedGroups, folded.length)}
          </button>
          <div className={motion.expand} data-open={foldedOpen} inert={!foldedOpen}>
            <div>
              <ul aria-label={copyPt.inicioFoldedLabel} className={styles.groups}>
                {folded.map((group) => (
                  <GroupItem group={group} key={group.meta.id} />
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** "● 6 pedem atenção agora · 517 no total", the dot pulsing while something needs attention. */
export function PendingSummary({
  groups,
  total,
}: {
  groups: readonly PanelGroup[];
  total: number;
}): ReactElement {
  const urgent = attentionCount(groups);
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      {urgent > 0 ? (
        <span aria-hidden="true" className={cn(styles.attentionDot, motion.pulse)} />
      ) : null}
      <span className="truncate">
        {urgent > 0 ? (
          <>
            <span>{formatMessage(copyPt.inicioPendingUrgent, urgent)}</span>
            {" · "}
          </>
        ) : null}
        <span>{formatMessage(copyPt.inicioPendingTotalShort, total.toLocaleString("pt-BR"))}</span>
      </span>
    </span>
  );
}
