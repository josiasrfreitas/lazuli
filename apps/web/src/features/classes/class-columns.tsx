import Link from "next/link";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Badge, Tooltip, TooltipTrigger, TooltipContent, type DataTableColumn } from "@lazuli/ui";
import {
  classOccupancyIndicator,
  classScheduleGroups,
  formatClassScheduleTime,
  formatFormat,
  formatScheduleType,
} from "./labels";
import { classListReturnUrl, type ClassListParams } from "./class-list-model";

export type ClassRow = RouterOutputs["classes"]["list"]["rows"][number];
const COLUMN_WIDTHS = {
  teacher: "standard",
  schedule: "wide",
  occupancy: "narrow",
} as const satisfies Record<string, NonNullable<DataTableColumn<ClassRow>["width"]>>;
const WIDE_STAGE_LENGTH = 24;
const MEDIUM_STAGE_LENGTH = 16;

export function classColumns(
  params: ClassListParams,
  rows: readonly ClassRow[] = [],
): readonly DataTableColumn<ClassRow>[] {
  const back = classListReturnUrl(params);
  const longestStage = Math.max(
    0,
    ...rows.map((row) => (row.sharedStage?.name ?? "Individual").length),
  );
  const stageWidth = classStageWidth(longestStage);
  return [
    {
      id: "stage",
      header: "Estágio",
      width: stageWidth,
      cell: (row: ClassRow) => <ClassStageLink row={row} back={back} />,
    },
    {
      id: "type",
      header: "Modalidade",
      cell: scheduleTypeCell,
    },
    { id: "format", header: "Formato", cell: (row: ClassRow) => formatFormat(row.format) },
    {
      id: "teacher",
      header: "Docente",
      width: COLUMN_WIDTHS.teacher,
      cell: (row: ClassRow) => row.currentTeacher?.name ?? "Sem docente",
    },
    {
      id: "schedule",
      header: "Horários",
      width: COLUMN_WIDTHS.schedule,
      cell: scheduleCell,
    },
    {
      id: "occupancy",
      header: "Ocupação",
      width: COLUMN_WIDTHS.occupancy,
      numeric: true,
      cell: occupancyCell,
    },
  ];
}

function classStageWidth(length: number): "wide" | "medium" | "standard" {
  if (length > WIDE_STAGE_LENGTH) return "wide";
  return length > MEDIUM_STAGE_LENGTH ? "medium" : "standard";
}

function ClassStageLink({ row, back }: { row: ClassRow; back: string }): ReactElement {
  const stage = row.sharedStage?.name ?? "Individual";
  return (
    <Link
      aria-label={`Abrir turma ${stage} (${row.portalClassName})`}
      className="font-medium text-interactive underline-offset-2 hover:underline focus-visible:shadow-focus"
      href={`/turmas/${row.id}?voltar=${encodeURIComponent(back)}`}
    >
      {stage}
    </Link>
  );
}

function scheduleCell(row: ClassRow): ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span tabIndex={0} className="block max-w-full overflow-x-auto" />}
        aria-label={formatClassScheduleTime(row.scheduleSlots)}
      >
        {classScheduleGroups(row.scheduleSlots).map((interval) => (
          <span key={interval} className="block whitespace-nowrap">
            {interval}
          </span>
        ))}
      </TooltipTrigger>
      <TooltipContent>{formatClassScheduleTime(row.scheduleSlots)}</TooltipContent>
    </Tooltip>
  );
}

function occupancyCell({ occupancy, capacity }: ClassRow): ReactElement {
  const indicator = classOccupancyIndicator(occupancy, capacity);
  const detail = `${indicator.label}. Capacidade máxima: ${capacity} alunos.`;
  return (
    <Tooltip>
      <TooltipTrigger render={<span tabIndex={0} />} aria-label={`${occupancy} alunos. ${detail}`}>
        <Badge variant={indicator.variant}>
          <span className="font-numeric">{occupancy}</span>
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{detail}</TooltipContent>
    </Tooltip>
  );
}

function scheduleTypeCell(row: ClassRow): ReactElement {
  return (
    <Badge variant={row.scheduleType === "PERSONALIZED" ? "neutral" : "info"}>
      {formatScheduleType(row.scheduleType)}
    </Badge>
  );
}
