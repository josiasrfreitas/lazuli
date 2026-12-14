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

/** The sum of one column of a pinnable view, from the scenario or the person's own read. */
function useViewSum(context: PinContext, target: { id: string; column: string }): number | null {
  const scenario = context.scenario?.(SCENARIO_PIN(target.id));
  const read = usePinnedViewResults({
    id: scenario ? "" : target.id,
    period: context.period,
    today: context.today,
  });
  return sumOf(scenario ?? (read.state === "ready" ? read.results : undefined), target);
}

type KeyNumber = { label: string; value: number | null; mark?: boolean };

function pendingNumbers(pending: PendingState): KeyNumber[] {
  const ready = pending.status === "ready" ? pending : null;
  return [
    {
      label: copyPt.inicioKeyUrgent,
      value: ready ? attentionCount(ready.groups) : null,
      mark: true,
    },
    { label: copyPt.inicioKeyPending, value: ready ? ready.total : null },
  ];
}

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
  const students = useViewSum(context, { id: "indicadores", column: "alunos" });
  const waiting = useViewSum(context, { id: "demanda", column: "fila_regular" });
  const items: KeyNumber[] = [
    { label: copyPt.inicioKeyStudents, value: students },
    { label: copyPt.inicioKeyWaiting, value: waiting },
    ...pendingNumbers(pending),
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
