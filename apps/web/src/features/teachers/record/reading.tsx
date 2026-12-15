"use client";
import type { ReactElement } from "react";
import { TriangleAlert } from "lucide-react";
import { formatClassScheduleType } from "@lazuli/domain";
import { Badge } from "@lazuli/ui";
import { TweenedValue } from "~/features/analytics/card-frame";
import copyPt from "../../../i18n/pt";
import { classTitle, scheduleText, type RecordClass } from "./format";
import styles from "./reading.module.css";

/** The kind of class when its title does not say it already. */
export function ClassType({ row }: { row: RecordClass }): ReactElement | null {
  const type = formatClassScheduleType(row.scheduleType);
  return row.scheduleType === "REGULAR" || type === classTitle(row) ? null : (
    <Badge variant="neutral">{type}</Badge>
  );
}

/** One class, said by stage, days and time, never by its code. */
export function ClassIdentity({ row }: { row: RecordClass }): ReactElement {
  return (
    <span className={styles.identity}>
      <span className={styles.title}>
        <strong title={row.stages.length > 1 ? row.stages.join(", ") : undefined}>
          {classTitle(row)}
        </strong>
        <ClassType row={row} />
      </span>
      <small>{scheduleText(row.schedule) || copyPt.timetableNotSet}</small>
    </span>
  );
}

/** A number that asks for attention carries a mark and words, not only a colour. */
export function Reading({
  value,
  format,
  alert,
  label,
}: {
  value: number | null;
  format: (value: number) => string;
  alert?: string | undefined;
  /** Spoken only; leave it out where the label is already on the screen. */
  label?: string;
}): ReactElement {
  return (
    <span className={styles.reading} data-alert={alert ? true : undefined} title={alert}>
      {label && <span className="sr-only">{label} </span>}
      {alert && <TriangleAlert aria-hidden="true" />}
      {value === null ? (
        <span className={styles.missing}>{copyPt.indicatorWithoutData}</span>
      ) : (
        <TweenedValue value={value} format={format} />
      )}
      {alert && <span className="sr-only">, {alert}</span>}
    </span>
  );
}
