"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import type { ReactElement } from "react";

/*
 * The period input of the Analytics page: a semester for Pedagógico, a calendar year for
 * Financeiro. Sized to its content; the label stays visible beside it.
 */

export function PeriodSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <div className="flex items-center gap-2 text-caption text-muted-foreground">
      {label}
      <Select<string>
        items={options.map((option) => ({ label: option.label, value: option.value }))}
        onValueChange={(next) => {
          if (next !== null) onChange(next);
        }}
        value={value}
      >
        <SelectTrigger aria-label={label} className="w-auto min-w-28" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {options.map((option) => (
            <SelectItem key={option.value} label={option.label} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
