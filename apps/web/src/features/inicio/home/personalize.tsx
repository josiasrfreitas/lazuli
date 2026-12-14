"use client";

import copyPt from "../../../i18n/pt";
import { Button } from "@lazuli/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { cn } from "@lazuli/ui/lib/utils";
import { Check, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useId, type ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import motion from "../../catalog-blocks/motion.module.css";
import { setSemester } from "./preferences";
import type { PreferencesHandle } from "./preferences-store";
import styles from "./home.module.css";

/*
 * The personalization model of the Início (issue #365), one for every composition: a quiet
 * "Personalizar" in the header turns the page itself into its editor. Nothing moves to another
 * screen: each pinned chart shows its controls in place (earlier, later, wider, remove), the grid
 * ends with "Adicionar gráfico" (the catalog of views the person may pin, in a side sheet),
 * Pendências groups can be brought up or folded away, suggestions can be dismissed, and this bar
 * holds what belongs to the whole page: the semester the charts follow, "Restaurar padrão" and
 * "Concluir", the one primary action while editing. Every change is saved as it is made.
 */

const PERIOD_STALE_MS = 300_000;
const CURRENT = "__current__";

export function PersonalizeButton({
  editing,
  onToggle,
}: {
  editing: boolean;
  onToggle: () => void;
}): ReactElement {
  return (
    <Button
      aria-pressed={editing}
      onClick={onToggle}
      title={copyPt.inicioPersonalize}
      size="icon-sm"
      variant="ghost"
    >
      <SlidersHorizontal aria-hidden="true" />
      <span className="sr-only">{copyPt.inicioPersonalize}</span>
    </Button>
  );
}

function SemesterSelect({
  handle,
  enabled,
}: {
  handle: PreferencesHandle;
  enabled: boolean;
}): ReactElement | null {
  const labelId = useId();
  const periods = trpc.dashboard.pedagogicalPeriods.useQuery(undefined, {
    enabled,
    staleTime: PERIOD_STALE_MS,
  });
  const names = periods.data?.periods.map((term) => term.period) ?? [];
  if (!enabled || names.length === 0) return null;
  const items = [
    { value: CURRENT, label: copyPt.analyticsCurrentSemester },
    ...names.slice(1).map((name) => ({ value: name, label: name })),
  ];
  return (
    <span className="inline-flex items-center gap-2">
      <span className={styles.barLabel} id={labelId}>
        {copyPt.inicioChartsFollow}
      </span>
      <span className="w-44">
        <Select<string>
          items={items}
          onValueChange={(next) =>
            handle.update((current) =>
              setSemester(current, next === null || next === CURRENT ? null : next),
            )
          }
          value={handle.preferences.semester ?? CURRENT}
        >
          <SelectTrigger aria-labelledby={labelId} size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </span>
    </span>
  );
}

export function PersonalizeBar({
  handle,
  onDone,
  periodsEnabled = true,
}: {
  handle: PreferencesHandle;
  onDone: () => void;
  /** False where the page cannot read the semesters (a profile preview). */
  periodsEnabled?: boolean;
}): ReactElement {
  return (
    <div
      aria-label={copyPt.inicioPersonalizing}
      className={cn(styles.bar, motion.enter)}
      role="region"
    >
      <div className="grid min-w-0 gap-0.5">
        <p className={styles.barTitle}>{copyPt.inicioPersonalizing}</p>
        <p className={styles.barText}>{copyPt.inicioPersonalizingDetail}</p>
      </div>
      <div className={styles.barEnd}>
        <SemesterSelect enabled={periodsEnabled} handle={handle} />
        <Button disabled={!handle.customized} onClick={handle.restore} size="sm" variant="ghost">
          <RotateCcw aria-hidden="true" />
          {copyPt.inicioRestore}
        </Button>
        <Button onClick={onDone} size="sm">
          <Check aria-hidden="true" />
          {copyPt.inicioDone}
        </Button>
      </div>
    </div>
  );
}
