import copyPt from "../../i18n/pt";
import { BookOpen, CalendarDays, Gauge, ListOrdered, Megaphone, UsersRound } from "lucide-react";
import type { TableFilterField } from "@lazuli/ui";
import { leadSourceFilterSchema, leadSourceLabels, z } from "@lazuli/validators";
import { leadInterestLabels, statusLabels } from "./labels";

const statuses = ["WAITING", "ENROLLED", "ARCHIVED"] as const;
const interests = ["UNKNOWN", "LOW", "MEDIUM", "HIGH"] as const;
const sources = leadSourceFilterSchema.options;
type LeadSourceFilter = (typeof sources)[number];
const queues = ["regular", "ppt", "unspecified"] as const;
type Queue = (typeof queues)[number];
const queueLabels: Record<Queue, string> = {
  regular: copyPt.blocksWaitingClass,
  ppt: copyPt.blocksWaitingPpt,
  unspecified: copyPt.formatToBeDefined2,
};
/** The stage of who has none, as the Início's queue by stage links to it. */
const UNKNOWN_STAGE = "unknown";
const stageIdSchema = z.union([z.string().uuid(), z.literal(UNKNOWN_STAGE)]);
export type LeadStage = { id: string; name: string };
export type LeadFilterParams = {
  situacao: string;
  interesse: string;
  origem: string;
  /** Who waits for a class, by kind of queue; one person counts once, as on the Início. */
  fila: string;
  estagio: string;
  /** The first day of arrival, as Captação links to its ninety days. */
  desde: string;
};
export const NO_LEAD_FILTERS: LeadFilterParams = {
  situacao: "ALL",
  interesse: "ALL",
  origem: "ALL",
  fila: "ALL",
  estagio: "ALL",
  desde: "",
};

function sourceLabel(source: LeadSourceFilter): string {
  return source === "UNSPECIFIED" ? copyPt.notInformed : leadSourceLabels[source];
}

export function leadFilterInput(params: LeadFilterParams): {
  statuses: ("ARCHIVED" | "WAITING" | "ENROLLED")[];
  interests: ("UNKNOWN" | "LOW" | "MEDIUM" | "HIGH")[];
  sources: LeadSourceFilter[];
  queue?: Queue;
  stageId?: string;
  arrivedFrom?: string;
} {
  const queue = queues.find((value) => value === params.fila);
  const arrivedFrom = z.string().date().safeParse(params.desde);
  const stage = stageIdSchema.safeParse(params.estagio);
  return {
    statuses: statuses.filter((value) => params.situacao.split(",").includes(value)),
    interests: interests.filter((value) => params.interesse.split(",").includes(value)),
    sources: sources.filter((value) => params.origem.split(",").includes(value)),
    ...(queue ? { queue } : {}),
    ...(stage.success ? { stageId: stage.data } : {}),
    ...(arrivedFrom.success ? { arrivedFrom: arrivedFrom.data } : {}),
  };
}
type Change = (value: Partial<LeadFilterParams>) => void;

/** Who the person is to the school: status, interest and where they came from. */
function profileFields(params: LeadFilterParams, change: Change): TableFilterField[] {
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

export function leadFilterFields(
  params: LeadFilterParams,
  { stages, change }: { stages: readonly LeadStage[]; change: Change },
): TableFilterField[] {
  const selected = leadFilterInput(params);
  return [
    ...profileFields(params, change),
    {
      id: "fila",
      label: copyPt.blocksQueue,
      kind: "options",
      icon: ListOrdered,
      options: queues.map((id) => ({ id, label: queueLabels[id] })),
      selected: selected.queue ? [selected.queue] : [],
      onChange: (values) => change({ fila: values.at(-1) ?? "ALL" }),
      onClear: () => change({ fila: "ALL" }),
    },
    {
      id: "estagio",
      label: copyPt.stage,
      kind: "options",
      icon: BookOpen,
      options: [
        ...stages.map(({ id, name }) => ({ id, label: name })),
        { id: UNKNOWN_STAGE, label: copyPt.analyticsNoStageAssigned },
      ],
      selected: selected.stageId ? [selected.stageId] : [],
      onChange: (values) => change({ estagio: values.at(-1) ?? "ALL" }),
      onClear: () => change({ estagio: "ALL" }),
    },
    {
      id: "desde",
      label: copyPt.blocksArrivedFrom,
      kind: "period",
      icon: CalendarDays,
      from: selected.arrivedFrom ?? "",
      to: "",
      onChange: (from) => change({ desde: from }),
      onClear: () => change({ desde: "" }),
    },
  ];
}
