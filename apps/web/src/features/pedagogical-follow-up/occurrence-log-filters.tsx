"use client";

import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";
import { shiftDate, schoolToday } from "~/features/class-records/calendar-model";
import { CATEGORY, OCCURRENCE_STATUS } from "./shared";
import styles from "./occurrence-log.module.css";

export type LogPeriod = "all" | "7" | "30" | "90";
export type OccurrenceLogFilters = {
  search: string;
  category: keyof typeof CATEGORY | "";
  status: keyof typeof OCCURRENCE_STATUS | "";
  classId: string;
  period: LogPeriod;
  page: number;
};
export const EMPTY_LOG_FILTERS: OccurrenceLogFilters = {
  search: "",
  category: "",
  status: "",
  classId: "",
  period: "all",
  page: 1,
};
const PERIODS: { value: LogPeriod; label: string }[] = [
  { value: "all", label: "Todo o período" },
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
];

export function periodStart(period: LogPeriod): string | undefined {
  return period === "all" ? undefined : shiftDate(schoolToday(), -Number(period));
}

export function activeFilterCount(filters: OccurrenceLogFilters): number {
  return [filters.category, filters.status, filters.classId, filters.period !== "all"].filter(
    Boolean,
  ).length;
}

/**
 * Search on its own line, then a single row of compact selects that scrolls sideways on a
 * phone instead of wrapping into a wall of controls.
 */
export function OccurrenceLogToolbar({
  filters,
  onChange,
  classes,
  searchOnly = false,
}: {
  filters: OccurrenceLogFilters;
  onChange: (next: Partial<OccurrenceLogFilters>) => void;
  classes: { id: string; name: string }[];
  searchOnly?: boolean;
}): ReactNode {
  const active = activeFilterCount(filters);
  return (
    <div className={styles.toolbar} data-search-only={searchOnly || undefined}>
      <div className={styles.search}>
        <Search aria-hidden="true" className={styles.searchIcon} />
        <Input
          type="search"
          aria-label={searchOnly ? "Buscar intervenções" : "Buscar ocorrências"}
          placeholder="Buscar por aluno ou título"
          value={filters.search}
          onChange={(event) => onChange({ search: event.target.value })}
        />
      </div>
      {!searchOnly && (
        <Filters filters={filters} onChange={onChange} classes={classes} active={active} />
      )}
    </div>
  );
}

function Filters({
  filters,
  onChange,
  classes,
  active,
}: {
  filters: OccurrenceLogFilters;
  onChange: (next: Partial<OccurrenceLogFilters>) => void;
  classes: { id: string; name: string }[];
  active: number;
}): ReactNode {
  return (
    <div className={styles.filters} role="group" aria-label="Filtros">
      <FilterSelect
        label="Período"
        value={filters.period}
        onChange={(value) => onChange({ period: (value || "all") as LogPeriod })}
        choices={PERIODS}
      />
      <FilterSelect
        label="Contexto"
        value={filters.category}
        onChange={(value) => onChange({ category: value as OccurrenceLogFilters["category"] })}
        choices={[
          { value: "", label: "Todos os contextos" },
          ...Object.entries(CATEGORY).map(([value, label]) => ({ value, label })),
        ]}
      />
      <FilterSelect
        label="Situação"
        value={filters.status}
        onChange={(value) => onChange({ status: value as OccurrenceLogFilters["status"] })}
        choices={[
          { value: "", label: "Todas as situações" },
          ...Object.entries(OCCURRENCE_STATUS).map(([value, label]) => ({ value, label })),
        ]}
      />
      {classes.length > 1 && (
        <FilterSelect
          label="Turma"
          value={filters.classId}
          onChange={(value) => onChange({ classId: value })}
          choices={[
            { value: "", label: "Todas as turmas" },
            ...classes.map((row) => ({ value: row.id, label: row.name })),
          ]}
        />
      )}
      {active > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="md"
          onClick={() => onChange({ category: "", status: "", classId: "", period: "all" })}
        >
          <X aria-hidden="true" /> Limpar
        </Button>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  choices,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  choices: { value: string; label: string }[];
}): ReactNode {
  const items = choices.map((choice) => ({ ...choice, value: choice.value || "__all" }));
  return (
    <div className={styles.filter} data-active={value !== "" && value !== "all"}>
      <Select
        items={items}
        value={value || "__all"}
        onValueChange={(selected) => onChange(selected === "__all" || !selected ? "" : selected)}
      >
        <SelectTrigger aria-label={label} size="md">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((choice) => (
            <SelectItem key={choice.value} value={choice.value}>
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
