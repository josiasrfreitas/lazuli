import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";

type Slot = { weekday: string; startTime: string; endTime: string };
type Progress = {
  id: string;
  stage: string;
  startDate: string;
  endDate: string | null;
};

const WEEKDAYS: readonly [string, string][] = [
  ["MONDAY", copyPt.monday],
  ["TUESDAY", copyPt.tuesday],
  ["WEDNESDAY", copyPt.wednesday],
  ["THURSDAY", copyPt.thursday],
  ["FRIDAY", copyPt.friday],
  ["SATURDAY", copyPt.saturday],
  ["SUNDAY", copyPt.sunday],
];
const listed = new Intl.ListFormat("pt-BR", { type: "conjunction" });
const shortMonth = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });
const longMonth = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });

/** "Terça e quinta, 19:00 às 20:30": days that share a time are said together. */
export function scheduleText(slots: readonly Slot[]): string {
  const days = WEEKDAYS.flatMap(([weekday, label]) =>
    slots
      .filter((slot) => slot.weekday === weekday)
      .toSorted((left, right) => left.startTime.localeCompare(right.startTime))
      .map((slot) => ({ ...slot, label })),
  );
  const times = new Map<string, typeof days>();
  for (const day of days) {
    const time = `${day.startTime}-${day.endTime}`;
    times.set(time, [...(times.get(time) ?? []), day]);
  }
  const text = [...times.values()]
    .map((group) =>
      formatMessage(
        copyPt.formatScheduleRange,
        listed.format(group.map((day) => day.label.toLocaleLowerCase("pt-BR"))),
        group[0]?.startTime,
        group[0]?.endTime,
      ),
    )
    .join("; ");
  return sentence(text);
}

export function sentence(text: string): string {
  return text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1);
}

/** "2026-11" as "Novembro". */
export function monthName(month: string): string {
  return sentence(longMonth.format(new Date(`${month}-01T00:00:00Z`)));
}

/** "fev a set/2026", "nov/2025 a mar/2026" or, within one month, "fev/2026". */
export function stagePeriod(startDate: string, endDate: string | null): string {
  const start = monthOf(startDate);
  if (!endDate) return formatMessage(copyPt.formatSince3, `${start.name}/${start.year}`);
  const end = monthOf(endDate);
  const last = `${end.name}/${end.year}`;
  if (start.year !== end.year)
    return formatMessage(copyPt.inicioAnswerMonths, `${start.name}/${start.year}`, last);
  return start.name === end.name
    ? last
    : formatMessage(copyPt.inicioAnswerMonths, start.name, last);
}

function monthOf(date: string): { name: string; year: string } {
  return {
    name: shortMonth.format(new Date(`${date}T00:00:00Z`)).replace(".", ""),
    year: date.split("-")[0] ?? "",
  };
}

type ClassEnrollment = {
  current: boolean;
  class: { id: string; schedule: readonly Slot[] };
  progress: readonly Progress[];
};

/**
 * The class of a record in words: nothing for the one class the header already describes, and the
 * stage with its days and time for any other.
 */
export function classOutsideHeader(
  enrollments: readonly ClassEnrollment[],
  classId: string,
): string | null {
  const own = enrollments.find((row) => row.class.id === classId);
  const onlyCurrent = enrollments.filter((row) => row.current).length === 1;
  if (!own || (own.current && onlyCurrent)) return null;
  return (
    [own.progress.at(-1)?.stage, scheduleText(own.class.schedule)].filter(Boolean).join(", ") ||
    null
  );
}

/** The progress of an enrollment under way on `today`. */
export function currentProgress<Row extends Progress>(
  rows: readonly Row[],
  today: string,
): Row | undefined {
  return rows.find((row) => row.startDate <= today && (!row.endDate || row.endDate >= today));
}

/**
 * The stages around the current one, over every enrollment. A transfer continues the same stage in
 * another class, so a stage with the current name is never its own past.
 */
export function stagesAround<Row extends Progress>(
  rows: readonly Row[],
  current: Progress,
): { previous: Row[]; next: Row[] } {
  const others = rows.filter((row) => row.id !== current.id && row.stage !== current.stage);
  return {
    previous: others
      .filter((row) => row.startDate < current.startDate)
      .toSorted((left, right) => right.startDate.localeCompare(left.startDate)),
    next: others
      .filter((row) => row.startDate > current.startDate)
      .toSorted((left, right) => left.startDate.localeCompare(right.startDate)),
  };
}
