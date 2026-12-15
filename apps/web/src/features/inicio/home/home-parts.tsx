"use client";

import copyPt from "../../../i18n/pt";
import type { StaffRole } from "@lazuli/auth/roles";
import { cn } from "@lazuli/ui/lib/utils";
import { Button } from "@lazuli/ui/components/button";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import motion from "../../catalog-blocks/motion.module.css";
import { statValue, type Results } from "../../catalog-blocks/spec";
import { useTweenedNumber } from "../../catalog-blocks/use-motion";
import { attentionCount } from "../pending-model";
import type { PendingState } from "../pending-panel";
import type { PinContext } from "./pinned-card";
import { trpc } from "~/lib/trpc";
import type { Pin } from "./preferences";
import { shortcutsFor } from "./shortcuts";
import styles from "./home.module.css";

/* Small pieces the compositions share: shortcuts, the day's key numbers, a section heading. */

export function SectionHeading({
  title,
  detail,
  id,
}: {
  title: string;
  detail?: string | undefined;
  id?: string;
}): ReactElement {
  return (
    <div className={styles.sectionHeading}>
      <h2 className={styles.sectionTitle} id={id}>
        {title}
      </h2>
      {detail ? <p className={styles.sectionDetail}>{detail}</p> : null}
    </div>
  );
}

const SHORTCUT_STYLES = {
  list: { group: styles.shortcuts, item: styles.shortcut },
  tiles: { group: styles.tiles, item: styles.tile },
  chips: { group: styles.chips, item: styles.chip },
} as const;

/**
 * Shortcuts as rows, as tiles that share the height of the Visão geral's right column, or as chips
 * under the chat's suggestions.
 */
export function Shortcuts({
  role,
  variant = "list",
}: {
  role: StaffRole;
  variant?: keyof typeof SHORTCUT_STYLES;
}): ReactElement | null {
  const shortcuts = shortcutsFor(role);
  if (shortcuts.length === 0) return null;
  return (
    <nav aria-label={copyPt.inicioShortcuts}>
      <ul className={cn(SHORTCUT_STYLES[variant].group, motion.stagger)}>
        {shortcuts.map((shortcut) => {
          const Icon = shortcut.icon;
          return (
            <li key={shortcut.href}>
              <Link
                className={SHORTCUT_STYLES[variant].item}
                href={shortcut.href}
                title={shortcut.hint}
              >
                <Icon aria-hidden="true" className={styles.shortcutIcon} />
                <span className={styles.shortcutText}>
                  <span className={styles.shortcutLabel}>{shortcut.label}</span>
                </span>
                {variant === "chips" ? null : (
                  <ArrowUpRight aria-hidden="true" className={styles.shortcutArrow} />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Tweened({ value }: { value: number | null }): ReactElement {
  const shown = useTweenedNumber(value ?? 0);
  return <>{value === null ? "—" : Math.round(shown).toLocaleString("pt-BR")}</>;
}

function sumOf(
  results: Results | undefined,
  { id, column }: { id: string; column: string },
): number | null {
  const result = results?.[id];
  return result?.status === "ok"
    ? statValue({ rows: result.rows, column, aggregate: "sum" })
    : null;
}

const SCENARIO_PIN = (view: string): Pin => ({
  id: `view:${view}`,
  kind: "view",
  view,
  size: "normal",
});

type Source = { isError: boolean; refetch: () => Promise<object> };
type KeyNumber = { label: string; value: number | null; mark?: boolean };
type SourceError = { label: string; retry: () => void };

function failure(label: string, source: Source): SourceError[] {
  return source.isError ? [{ label, retry: () => void source.refetch() }] : [];
}

function usePeriod(
  context: PinContext,
  enabled: boolean,
): { periodId: string; errors: SourceError[] } {
  const periods = trpc.dashboard.pedagogicalPeriods.useQuery(undefined, { enabled });
  const terms = periods.data?.periods;
  const term = terms?.find((item) => item.period === context.period.semester) ?? terms?.[0];
  return { periodId: term?.id ?? "", errors: enabled ? failure(copyPt.semester, periods) : [] };
}

type Highlights = { items: KeyNumber[]; errors: SourceError[] };

function useSemesterCounts(periodId: string): Highlights {
  const enabled = Boolean(periodId);
  const indicators = trpc.dashboard.pedagogicalIndicators.useQuery(
    { periodId, group: "age" },
    { enabled },
  );
  const demand = trpc.dashboard.pedagogicalDemand.useQuery({ periodId }, { enabled });
  return {
    items: [
      {
        label: copyPt.inicioKeyStudents,
        value: indicators.data?.groups.reduce((total, group) => total + group.base, 0) ?? null,
      },
      {
        label: copyPt.inicioKeyWaiting,
        value: demand.data?.rows.reduce((total, row) => total + row.waiting, 0) ?? null,
      },
    ],
    errors: enabled
      ? [...failure(copyPt.indicators, indicators), ...failure(copyPt.inicioKeyWaiting, demand)]
      : [],
  };
}

function useHighlights(context: PinContext): Highlights {
  const students = context.scenario?.(SCENARIO_PIN("indicadores"));
  const waiting = context.scenario?.(SCENARIO_PIN("demanda"));
  const simulated = Boolean(students && waiting);
  const active = trpc.dashboard.activeStudentCount.useQuery(undefined, { enabled: !simulated });
  const { periodId, errors } = usePeriod(context, !simulated);
  const semester = useSemesterCounts(simulated ? "" : periodId);
  if (simulated)
    return {
      items: [
        {
          label: copyPt.inicioKeyStudents,
          value: sumOf(students, { id: "indicadores", column: "alunos" }),
        },
        {
          label: copyPt.inicioKeyWaiting,
          value: sumOf(waiting, { id: "demanda", column: "fila_regular" }),
        },
      ],
      errors: [],
    };
  return {
    items: [{ label: copyPt.inicioActiveStudents, value: active.data ?? null }, ...semester.items],
    errors: [...failure(copyPt.inicioActiveStudents, active), ...errors, ...semester.errors],
  };
}

function pendingNumbers(pending: PendingState): KeyNumber[] {
  const ready = pending.status === "ready" && !pending.warning ? pending : null;
  return [
    {
      label: copyPt.inicioKeyUrgent,
      value: ready ? attentionCount(ready.groups) : null,
      mark: true,
    },
    { label: copyPt.inicioKeyPending, value: ready ? ready.total : null },
  ];
}

export function KeyNumbers({
  context,
  pending,
}: {
  context: PinContext;
  pending: PendingState;
}): ReactElement {
  const highlights = useHighlights(context);
  const items = [...highlights.items, ...pendingNumbers(pending)];
  return (
    <>
      {highlights.errors.map((error) => (
        <div role="alert" className="flex flex-wrap items-center gap-2" key={error.label}>
          <strong>{error.label}</strong>
          <span>{copyPt.analyticsCouldNotLoadThisData}</span>
          <Button variant="secondary" size="sm" onClick={error.retry}>
            {copyPt.tryAgain2}
          </Button>
        </div>
      ))}
      <dl className={cn(styles.keys, motion.stagger)}>
        {items.map((item) => (
          <div className={styles.key} key={item.label}>
            <dt className={styles.keyLabel}>
              {item.mark && (item.value ?? 0) > 0 ? (
                <span aria-hidden="true" className={cn(styles.keyDot, motion.pulse)} />
              ) : null}
              {item.label}
            </dt>
            <dd className={styles.keyValue}>
              <Tweened value={item.value} />
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
