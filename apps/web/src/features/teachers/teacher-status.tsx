import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Badge } from "@lazuli/ui";
import { dateLabel } from "./format";

const ISO_DATE_LENGTH = 10;

export function TeacherStatus({ departure, today }: TeacherStatusInput): ReactElement {
  if (!departure) return <Badge variant="success">{copyPt.activeFeminine}</Badge>;
  if (departure.toISOString().slice(0, ISO_DATE_LENGTH) > today)
    return (
      <span className="flex flex-wrap items-center gap-2">
        <Badge variant="warning">{copyPt.scheduledOutput}</Badge>
        <span className="text-caption text-muted-foreground">{dateLabel(departure)}</span>
      </span>
    );
  return <Badge variant="neutral">{copyPt.inactiveFeminine}</Badge>;
}

type TeacherStatusInput = {
  departure: Date | null | undefined;
  today: string;
};
