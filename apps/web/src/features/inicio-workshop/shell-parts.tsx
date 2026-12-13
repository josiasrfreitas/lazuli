"use client";

import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import type { ReactElement } from "react";

import { PERIOD_LABEL } from "./fixtures/views";
import { modulesFor, PERIODS, type Module, type Period, type WorkshopState } from "./model";

/* Small pieces every alternative uses: the greeting, today's date and the period control. */

/** The fictional person of the workshop; screenshots never show a real name. */
export const PERSON = "Marina";

export const TODAY_LABEL = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "America/Sao_Paulo",
}).format(new Date("2026-12-13T15:00:00-03:00"));

export type AltProps = {
  state: WorkshopState;
  set: (next: Partial<WorkshopState>) => void;
};

export function PeriodControl({
  value,
  onChange,
}: {
  value: Period;
  onChange: (period: Period) => void;
}): ReactElement {
  return (
    <SegmentedControl
      aria-label="Período"
      onValueChange={(next) => {
        if (next !== null) onChange(next as Period);
      }}
      size="sm"
      value={value}
    >
      {PERIODS.map((period) => (
        <SegmentedControlItem key={period} value={period}>
          {PERIOD_LABEL[period]}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

/** The module shown: the chosen one when the profile is offered it, its first module otherwise. */
export function shownModule(state: WorkshopState): Module {
  const modules = modulesFor(state.profile);
  return modules.includes(state.module) ? state.module : (modules[0] ?? "pedagogico");
}
