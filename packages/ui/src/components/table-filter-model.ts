import copyPt from "../i18n/pt.json";
import type { LucideIcon } from "lucide-react";

export type TableFilterOption = { id: string; label: string };
/** How two or more selected options combine: rows matching any of them, or all of them. */
export type TableFilterMatch = "any" | "all";
export type TableFilterMatchControl = {
  value: TableFilterMatch;
  onChange: (value: TableFilterMatch) => void;
};
/** Remote results belong to the current query and contain at most its first 20 matches. */
export type RemoteOptionsResult =
  | { status: "idle"; query: "" }
  | { status: "loading"; query: string }
  | { status: "error"; query: string; onRetry: () => void }
  | { status: "ready"; query: string; options: TableFilterOption[]; hasMore: boolean };
type FilterBase = {
  id: string;
  label: string;
  promoted?: boolean;
  icon?: LucideIcon;
  onClear: () => void;
};
export type TableFilterField = FilterBase &
  (
    | {
        kind: "options";
        presentation?: "dropdown";
        /** Single selection uses the shared select inside the filter popover. */
        selectionMode?: "single" | "multiple";
        options: TableFilterOption[];
        selected: string[];
        onChange: (values: string[]) => void;
        searchOptions?: (query: string) => (TableFilterOption & { description?: string })[];
        onSearch?: (value: string) => void;
        /**
         * Offers "Qualquer uma / Ambas (Todas)" once two or more options are selected.
         * Only for the default multiple checkbox presentation.
         */
        match?: TableFilterMatchControl;
      }
    | {
        kind: "remote-options";
        selected: string[];
        selectedOptions: TableFilterOption[];
        search: string;
        searchMaxLength?: number;
        result: RemoteOptionsResult;
        onSearchChange: (value: string) => void;
        onChange: (values: string[]) => void;
      }
    | { kind: "period"; from: string; to: string; onChange: (from: string, to: string) => void }
    | { kind: "amount"; from: string; to: string; onChange: (from: string, to: string) => void }
    | { kind: "toggle"; checked: boolean; onChange: (checked: boolean) => void }
  );

type OptionField = Extract<TableFilterField, { kind: "options" | "remote-options" }>;

/** The match mode in effect: only meaningful with two or more selected options. */
export function activeMatch(field: TableFilterField): TableFilterMatch | null {
  if (field.kind !== "options" || !field.match || field.selected.length < 2) return null;
  return field.match.value;
}

function optionSummary(field: OptionField): string {
  if (field.selected.length === 0) return "";
  const available = field.kind === "options" ? field.options : field.selectedOptions;
  const labels = field.selected.map(
    (id) => available.find((option) => option.id === id)?.label ?? "Seleção indisponível",
  );
  const text =
    labels.length <= 2
      ? labels.join(", ")
      : `${labels.slice(0, 2).join(", ")} +${labels.length - 2}`;
  return activeMatch(field) === "all" ? `${allMatchLabel(labels.length)}: ${text}` : text;
}

/** "Ambas" reads naturally for a pair; "Todas" covers three or more. */
export function allMatchLabel(selectedCount: number): string {
  return selectedCount === 2 ? copyPt.both : copyPt.allFeminine;
}

function rangeSummary(field: Extract<TableFilterField, { kind: "period" | "amount" }>): string {
  if (!field.from && !field.to) return "";
  const display = (value: string): string => {
    if (field.kind === "period") {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
      return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
    }
    const amount = Number(value);
    return Number.isFinite(amount)
      ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(amount)
      : value;
  };
  if (field.from && field.to) return `${display(field.from)} – ${display(field.to)}`;
  return field.from ? `≥ ${display(field.from)}` : `≤ ${display(field.to)}`;
}

export function summary(field: TableFilterField): string {
  if (field.kind === "toggle") return field.checked ? copyPt.active : "";
  if (field.kind === "options" || field.kind === "remote-options") return optionSummary(field);
  return rangeSummary(field);
}
