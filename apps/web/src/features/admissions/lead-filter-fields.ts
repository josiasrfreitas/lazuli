import copyPt from "../../i18n/pt";
import { Gauge, Megaphone, UsersRound } from "lucide-react";
import type { TableFilterField } from "@lazuli/ui";
import { leadSourceFilterSchema, leadSourceLabels } from "@lazuli/validators";
import { leadInterestLabels, statusLabels } from "./labels";

const statuses = ["WAITING", "ENROLLED", "ARCHIVED"] as const;
const interests = ["UNKNOWN", "LOW", "MEDIUM", "HIGH"] as const;
const sources = leadSourceFilterSchema.options;
type LeadSourceFilter = (typeof sources)[number];
export type LeadFilterParams = { situacao: string; interesse: string; origem: string };

function sourceLabel(source: LeadSourceFilter): string {
  return source === "UNSPECIFIED" ? copyPt.notInformed : leadSourceLabels[source];
}

export function leadFilterInput(params: LeadFilterParams): {
  statuses: ("ARCHIVED" | "WAITING" | "ENROLLED")[];
  interests: ("UNKNOWN" | "LOW" | "MEDIUM" | "HIGH")[];
  sources: LeadSourceFilter[];
} {
  return {
    statuses: statuses.filter((value) => params.situacao.split(",").includes(value)),
    interests: interests.filter((value) => params.interesse.split(",").includes(value)),
    sources: sources.filter((value) => params.origem.split(",").includes(value)),
  };
}
export function leadFilterFields(
  params: LeadFilterParams,
  change: (value: Partial<LeadFilterParams>) => void,
): TableFilterField[] {
  const selected = leadFilterInput(params);
  return [
    {
      id: "situacao",
      label: "Status",
      kind: "options",
      promoted: true,
      icon: UsersRound,
      options: statuses.map((id) => ({ id, label: statusLabels[id] })),
      selected: selected.statuses,
      onChange: (values) => change({ situacao: values.join(",") || "ALL" }),
      onClear: () => change({ situacao: "ALL" }),
    },
    {
      id: "interesse",
      label: copyPt.interest2,
      kind: "options",
      promoted: true,
      icon: Gauge,
      options: interests.map((id) => ({ id, label: leadInterestLabels[id] })),
      selected: selected.interests,
      onChange: (values) => change({ interesse: values.join(",") || "ALL" }),
      onClear: () => change({ interesse: "ALL" }),
    },
    {
      id: "origem",
      label: copyPt.source2,
      kind: "options",
      promoted: true,
      icon: Megaphone,
      options: sources.map((id) => ({ id, label: sourceLabel(id) })),
      selected: selected.sources,
      onChange: (values) => change({ origem: values.join(",") || "ALL" }),
      onClear: () => change({ origem: "ALL" }),
    },
  ];
}
