import copyPt from "../../i18n/pt";
import { pptTeacherLabel } from "~/lib/format";
import { formatClassScheduleType, type ClassNameInput } from "@lazuli/domain";
import type { JSX as ReactJSX } from "react";
import type { CalendarEvent, CalendarEventRenderContext } from "@lazuli/ui";
import { Check, UserRound } from "lucide-react";
import styles from "./occurrence-calendar-event.module.css";

export type OccurrenceCalendarEvent = CalendarEvent & {
  teacherName: string | null;
  substitute: boolean;
  stageName: string | null;
  scheduleType: ClassNameInput["scheduleType"];
  format: string;
};

export function OccurrenceLessonCard({
  event,
  context,
}: {
  event: OccurrenceCalendarEvent;
  context: CalendarEventRenderContext;
}): ReactJSX.Element {
  const detailed = context.view === "day" || context.expanded;
  const teacher = `${event.teacherName ?? copyPt.teacherTbd}${event.substitute ? " " + copyPt.bulletSubstitute : ""}`;
  const stage =
    event.scheduleType === "PERSONALIZED"
      ? pptTeacherLabel(event.teacherName)
      : (event.stageName ?? copyPt.uninformedStage);
  const format = event.format === "ONLINE" ? copyPt.online : copyPt.inPerson;
  const metadata = `${stage} · ${formatClassScheduleType(event.scheduleType)} · ${format}`;
  return (
    <button
      type="button"
      className={styles.card}
      data-detailed={detailed}
      aria-pressed={context.selected}
      disabled={context.disabled}
      onClick={context.activate}
      aria-label={`${event.title} · ${event.startTime}–${event.endTime} · ${teacher} · ${metadata}`}
      title={`${event.title}\n${event.startTime}–${event.endTime}\n${teacher}\n${metadata}`}
    >
      <span className={styles.time}>
        <span>
          {event.startTime}–{event.endTime}
        </span>
        {context.selected && <Check aria-hidden="true" />}
      </span>
      <strong className={styles.title} data-calendar-detail>
        {event.title}
      </strong>
      <span className={styles.teacher}>
        <UserRound aria-hidden="true" />
        <span>{teacher}</span>
      </span>
      <span className={styles.metadata}>{metadata}</span>
    </button>
  );
}
