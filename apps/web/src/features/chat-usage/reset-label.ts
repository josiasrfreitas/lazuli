import { formatMessage } from "../../i18n/format-message";
import { chatUsageCopy } from "./copy";

const SAO_PAULO = "America/Sao_Paulo";
const MILLISECONDS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

const weekdayFormatter = new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: SAO_PAULO });
const timeFormatter = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: SAO_PAULO,
});
const SUNDAY = "domingo";

/** "renova em 2 h 10 min" within a day, "renova na segunda-feira" further away. */
export function resetLabel(resetsAt: string, now: Date): string {
  const reset = new Date(resetsAt);
  const minutes = Math.ceil((reset.getTime() - now.getTime()) / MILLISECONDS_PER_MINUTE);
  if (minutes <= 0) return chatUsageCopy.lessThanAMinute;
  if (minutes < MINUTES_PER_HOUR * HOURS_PER_DAY) {
    const hours = Math.floor(minutes / MINUTES_PER_HOUR);
    const rest = minutes % MINUTES_PER_HOUR;
    const parts = [
      hours > 0 ? `${hours} ${chatUsageCopy.hours}` : null,
      rest > 0 ? `${rest} ${chatUsageCopy.minutes}` : null,
    ].filter((part) => part !== null);
    return formatMessage(chatUsageCopy.renewsIn, parts.join(" "));
  }
  const weekday = weekdayFormatter.format(reset);
  return `${weekday === SUNDAY ? chatUsageCopy.renewsOnSunday : chatUsageCopy.renewsOn} ${weekday}`;
}

/** "às 16:40" today, "segunda-feira às 00:00" another day: when a refused chat answers again. */
export function resetMoment(resetsAt: string, now: Date | "month"): string {
  const reset = new Date(resetsAt);
  const time = timeFormatter.format(reset);
  const at = `${chatUsageCopy.at} ${time}`;
  if (now === "month")
    return `${reset.toLocaleDateString("pt-BR", { timeZone: SAO_PAULO, day: "numeric", month: "long" })} ${at}`;
  const sameDay = weekdayFormatter.format(reset) === weekdayFormatter.format(now);
  const soon =
    reset.getTime() - now.getTime() < HOURS_PER_DAY * MINUTES_PER_HOUR * MILLISECONDS_PER_MINUTE;
  return sameDay && soon ? at : `${weekdayFormatter.format(reset)} ${at}`;
}
