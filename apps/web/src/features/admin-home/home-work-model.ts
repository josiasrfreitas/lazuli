import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
const DAY_MS = 86_400_000;

function daysBetween(from: string, through: string): number {
  return Math.round((Date.parse(through) - Date.parse(from)) / DAY_MS);
}

export function departureDayLabel(today: string, departure: string): string {
  const days = daysBetween(today, departure);
  if (days === 0) return copyPt.today;
  if (days === 1) return copyPt.inADaysTime;
  if (days > 1) return formatMessage(copyPt.formatInDays, days);
  return formatMessage(copyPt.formatAgo2, -days, days === -1 ? "dia" : "dias");
}
