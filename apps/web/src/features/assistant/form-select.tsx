"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { cn } from "@lazuli/ui/lib/utils";
import {
  ChartArea,
  ChartBar,
  ChartColumn,
  ChartColumnStacked,
  ChartLine,
  ChartNoAxesCombined,
  ChartNoAxesGantt,
  ChartPie,
  Circle,
  Grid3x3,
  type LucideIcon,
} from "lucide-react";
import type { ReactElement } from "react";

import copyPt from "../../i18n/pt";
import type { ChartForm } from "./chart-form";

const FORMS: Record<ChartForm, { label: string; icon: LucideIcon; className?: string }> = {
  bar: { label: copyPt.assistantFormBar, icon: ChartColumn },
  "bar-horizontal": { label: copyPt.assistantFormBarHorizontal, icon: ChartBar },
  stacked: { label: copyPt.assistantFormStacked, icon: ChartColumnStacked },
  line: { label: copyPt.assistantFormLine, icon: ChartLine },
  area: { label: copyPt.area, icon: ChartArea },
  ring: { label: copyPt.assistantFormRing, icon: Circle, className: "stroke-[5px]" },
  "stacked-100": {
    label: copyPt.assistantFormShares,
    icon: ChartNoAxesGantt,
    className: "rotate-90",
  },
  combo: { label: copyPt.assistantFormCombo, icon: ChartNoAxesCombined },
  heatmap: { label: copyPt.assistantFormHeat, icon: Grid3x3 },
  pie: { label: copyPt.assistantFormPie, icon: ChartPie },
};

function FormName({ form }: { form: ChartForm }): ReactElement {
  const { label, icon: Icon, className } = FORMS[form];
  return (
    <span className="flex items-center gap-2">
      <Icon aria-hidden="true" className={cn("size-4 shrink-0", className)} />
      {label}
    </span>
  );
}

/** Draws the same data another way, for whoever is reading; the assistant is not told. */
export function FormSelect({
  forms,
  value,
  onChange,
}: {
  forms: readonly ChartForm[];
  value: ChartForm;
  onChange: (form: ChartForm) => void;
}): ReactElement {
  return (
    <Select<ChartForm>
      items={forms.map((form) => ({ label: FORMS[form].label, value: form }))}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      value={value}
    >
      <SelectTrigger aria-label={copyPt.assistantChartForm} size="sm" variant="quiet">
        <SelectValue>{(form: ChartForm) => <FormName form={form} />}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end">
        {forms.map((form) => (
          <SelectItem key={form} value={form}>
            <FormName form={form} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
