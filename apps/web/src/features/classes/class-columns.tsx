import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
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
    ...rows.map((row) => (row.sharedStage?.name ?? copyPt.individual).length),
  );
  const stageWidth = classStageWidth(longestStage);
  return [
    {
      id: "stage",
      header: copyPt.stage,
      width: stageWidth,
      cell: (row: ClassRow) => <ClassStageLink row={row} back={back} />,
    },
    {
      id: "type",
      header: copyPt.format2,
      cell: scheduleTypeCell,
    },
    { id: "format", header: copyPt.format, cell: (row: ClassRow) => formatFormat(row.format) },
    {
      id: "teacher",
      header: copyPt.teacher,
      width: COLUMN_WIDTHS.teacher,
      cell: (row: ClassRow) => row.currentTeacher?.name ?? copyPt.noTeacher,
    },
    {
      id: "schedule",
      header: copyPt.timetables,
      width: COLUMN_WIDTHS.schedule,
      cell: scheduleCell,
    },
    {
      id: "occupancy",
      header: copyPt.occupancy,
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
  const stage = row.sharedStage?.name ?? copyPt.individual;
  return (
    <Link
      aria-label={formatMessage(copyPt.formatOpenClass2, stage, row.portalClassName)}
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
  const detail = formatMessage(copyPt.formatMaximumCapacityStudents, indicator.label, capacity);
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span tabIndex={0} />}
        aria-label={formatMessage(copyPt.formatStudents2, occupancy, detail)}
      >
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
