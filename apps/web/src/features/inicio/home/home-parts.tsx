"use client";

import copyPt from "../../../i18n/pt";
import type { StaffRole } from "@lazuli/auth/roles";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import motion from "../../catalog-blocks/motion.module.css";
import { statValue, type Results } from "../../catalog-blocks/spec";
import { useTweenedNumber } from "../../catalog-blocks/use-motion";
import { attentionCount } from "../pending-model";
import type { PendingState } from "../pending-panel";
import type { PinContext } from "./pinned-card";
import { usePinnedViewResults } from "./pinnable";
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

/** Shortcuts as a list of rows (a rail) or a row of chips (under the chat's suggestions). */
export function Shortcuts({
  role,
  variant = "list",
}: {
  role: StaffRole;
  variant?: "list" | "chips";
}): ReactElement | null {
  const shortcuts = shortcutsFor(role);
  if (shortcuts.length === 0) return null;
  return (
    <nav aria-label={copyPt.inicioShortcuts}>
      <ul className={cn(variant === "chips" ? styles.chips : styles.shortcuts, motion.stagger)}>
        {shortcuts.map((shortcut) => {
          const Icon = shortcut.icon;
          return (
            <li key={shortcut.href}>
              <Link
                className={variant === "chips" ? styles.chip : styles.shortcut}
                href={shortcut.href}
              >
                <Icon aria-hidden="true" className={styles.shortcutIcon} />
                <span className={styles.shortcutText}>
                  <span className={styles.shortcutLabel}>{shortcut.label}</span>
                  {variant === "list" ? (
                    <span className={styles.shortcutHint}>{shortcut.hint}</span>
                  ) : null}
                </span>
                {variant === "list" ? (
                  <ArrowUpRight aria-hidden="true" className={styles.shortcutArrow} />
                ) : null}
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

function sumOf(results: Results | undefined, id: string, column: string): number | null {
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

/**
 * The day in four numbers: students this semester and the regular waiting list (pedagogy, which
 * every administrative profile reads), and what Pendências holds. No ratio is computed here: each
 * number is a sum the catalog already gives or a count of the person's own pending work.
 */
export function KeyNumbers({
  context,
  pending,
}: {
  context: PinContext;
  pending: PendingState;
}): ReactElement {
  const scenarioIndicators = context.scenario?.(SCENARIO_PIN("indicadores"));
  const scenarioDemand = context.scenario?.(SCENARIO_PIN("demanda"));
  const indicators = usePinnedViewResults({
    id: scenarioIndicators ? "" : "indicadores",
    period: context.period,
    today: context.today,
  });
  const demand = usePinnedViewResults({
    id: scenarioDemand ? "" : "demanda",
    period: context.period,
    today: context.today,
  });
  const students = sumOf(
    scenarioIndicators ?? (indicators.state === "ready" ? indicators.results : undefined),
    "indicadores",
    "alunos",
  );
  const waiting = sumOf(
    scenarioDemand ?? (demand.state === "ready" ? demand.results : undefined),
    "demanda",
    "fila_regular",
  );
  const ready = pending.status === "ready" ? pending : null;
  const items = [
    { label: copyPt.inicioKeyStudents, value: students },
    { label: copyPt.inicioKeyWaiting, value: waiting },
    {
      label: copyPt.inicioKeyUrgent,
      value: ready ? attentionCount(ready.groups) : null,
      mark: true,
    },
    { label: copyPt.inicioKeyPending, value: ready ? ready.total : null },
  ];
  return (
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
  );
}
