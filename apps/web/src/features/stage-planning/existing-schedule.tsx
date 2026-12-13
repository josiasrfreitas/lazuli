import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { CalendarDays } from "lucide-react";
import type { Planning } from "./shared";
import { dateLabel } from "./shared";
import styles from "./adjustments.module.css";

export const weekLabels = [
  copyPt.sun,
  copyPt.mon,
  copyPt.tue,
  copyPt.wed,
  copyPt.thu,
  copyPt.fri,
  copyPt.sat,
];
export function scheduledDays(
  data: Planning,
  { from, through }: { from: string; through: string },
): Planning["availableSessions"] {
  return data.availableSessions.filter(
    (session) => session.date >= from && session.date <= through,
  );
}
export function ExistingSchedule({
  sessions,
}: {
  sessions: Planning["availableSessions"];
}): ReactElement {
  if (sessions.some((session) => !session.startTime || !session.endTime)) {
    return (
      <p role="status" className={styles.existingSchedule}>
        {copyPt.loadingClassSchedules}
      </p>
    );
  }
  const groups = new Map<string, { days: Set<number>; dates: string[] }>();
  for (const session of sessions) {
    const time = `${session.startTime}–${session.endTime}`;
    const group = groups.get(time) ?? { days: new Set<number>(), dates: [] };
    group.days.add(new Date(`${session.date}T12:00:00Z`).getUTCDay());
    group.dates.push(session.date);
    groups.set(time, group);
  }
  return (
    <div id="existing-class-schedule" className={styles.existingSchedule}>
      <p>
        <CalendarDays size={15} aria-hidden="true" />
        {copyPt.theresAlreadyALessonAtThisInterval}
      </p>
      {groups.size > 0 ? (
        <ul>
          {[...groups.entries()].map(([time, group]) => (
            <li
              key={time}
              title={[...new Set(group.dates)].map((date) => dateLabel(date)).join(" · ")}
            >
              <strong>
                {[...group.days]
                  .toSorted((left, right) => left - right)
                  .map((day) => weekLabels[day])
                  .join(" e ")}
              </strong>
              <span>{time}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span>{copyPt.noLessonsScheduledOnTheDatesChosen}</span>
      )}
      {groups.size > 0 && <span>{copyPt.youCanAddAnotherTimeTheseDays}</span>}
    </div>
  );
}
