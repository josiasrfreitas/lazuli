const lessonDay = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** "seg., 7 de dez." for a civil date (YYYY-MM-DD). */
export function lessonDateLabel(date: string): string {
  return lessonDay.format(new Date(`${date}T12:00:00Z`));
}
