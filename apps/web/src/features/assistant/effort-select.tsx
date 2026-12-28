"use client";

import type { LapisEffort } from "@lazuli/api";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { Gauge } from "lucide-react";
import type { ReactElement } from "react";

import copyPt from "~/i18n/pt";

const efforts = ["low", "medium", "high"] as const satisfies readonly LapisEffort[];

export function effortLabel(effort: LapisEffort): string {
  return {
    low: copyPt.assistantEffortLow,
    medium: copyPt.medium,
    high: copyPt.high,
  }[effort];
}

/** How long the model thinks before the next answer. On a narrow screen only its icon shows. */
export function EffortSelect({
  onChange,
  value,
}: {
  onChange: (effort: LapisEffort) => void;
  value: LapisEffort;
}): ReactElement {
  return (
    <Select<LapisEffort>
      items={efforts.map((effort) => ({ label: effortLabel(effort), value: effort }))}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      value={value}
    >
      <SelectTrigger
        aria-label={copyPt.assistantEffort}
        size="sm"
        title={copyPt.assistantEffortHint}
        variant="quiet"
      >
        <Gauge aria-hidden="true" className="size-4 sm:hidden" />
        <span className="min-w-0 flex-1 truncate max-sm:sr-only">
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent side="top">
        {efforts.map((effort) => (
          <SelectItem key={effort} label={effortLabel(effort)} value={effort}>
            {effortLabel(effort)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
