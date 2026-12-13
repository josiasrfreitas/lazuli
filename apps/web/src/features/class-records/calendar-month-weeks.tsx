import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@lazuli/ui";
import { calendarDate, monday } from "./calendar-model";
import { adjacentMonth, monthWeeks } from "./calendar-month-weeks-model";
import styles from "./calendar-month-weeks.module.css";

export function CalendarMonthWeeks({
  date,
  weekDays,
  onSelectDate,
}: {
  date: string;
  weekDays: number;
  onSelectDate: (date: string) => void;
}): ReactElement {
  return (
    <div className={styles.selector} role="group" aria-label={copyPt.weeksOfTheMonth}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copyPt.previousMonth}
        onClick={() => onSelectDate(adjacentMonth(date, -1))}
      >
        <ChevronLeft />
      </Button>
      <span className={styles.month}>
        {calendarDate(date, { month: "short", year: "numeric" })}
      </span>
      <div className={styles.weeks}>
        {monthWeeks(date, weekDays).map((week) => (
          <button
            key={week.from}
            type="button"
            className={styles.week}
            aria-pressed={week.from === monday(date)}
            aria-label={formatMessage(
              copyPt.formatWeekOfTo,
              calendarDate(week.from, { day: "numeric", month: "long" }),
              calendarDate(week.through, { day: "numeric", month: "long" }),
            )}
            onClick={() => onSelectDate(week.selectDate)}
          >
            {calendarDate(week.from, { day: "2-digit" })}–
            {calendarDate(week.through, { day: "2-digit" })}
          </button>
        ))}
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copyPt.nextMonth}
        onClick={() => onSelectDate(adjacentMonth(date, 1))}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}
