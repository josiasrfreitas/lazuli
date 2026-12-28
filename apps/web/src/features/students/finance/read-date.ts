import { daysBetween, yearOf } from "@lazuli/domain/student-ledger";
import { parseDateBR } from "~/lib/masks";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";

const SHORT_DIGITS = 4;
const SHORT_YEAR_DIGITS = 6;
const YEARS_BACK = 10;
const YEARS_AHEAD = 5;
const HALF_YEAR = 183;

/** A school of today does not write a year like 2302: it is a typing slip until someone says so. */
export function plausible(iso: string, today: string): boolean {
  const distance = yearOf(iso) - yearOf(today);
  return distance >= -YEARS_BACK && distance <= YEARS_AHEAD;
}

/**
 * Accepts 30/08/2026, 30/08/26 and 30/08; the short forms take the year from `near`.
 * `past` is for what already happened: in January, 30/12 is the December that just went by; tomorrow is still
 * tomorrow, and gets its warning.
 */
export function readDate(
  text: string,
  { near, past = false }: { near: string; past?: boolean },
): string | null {
  const full = parseDateBR(text);
  if (full) return full;
  const digits = text.replaceAll(/\D/gu, "");
  if (digits.length === SHORT_YEAR_DIGITS)
    return parseDateBR(`${digits.slice(0, SHORT_DIGITS)}20${digits.slice(SHORT_DIGITS)}`);
  if (digits.length !== SHORT_DIGITS) return null;
  const iso = parseDateBR(`${digits}${yearOf(near)}`);
  return past && iso && daysBetween(near, iso) > HALF_YEAR
    ? parseDateBR(`${digits}${yearOf(near) - 1}`)
    : iso;
}

const MONTHS = 12;
const FULL_YEAR = 1000;
const LEAP_DAY = 29;
const LONGEST_MONTH = 31;
const month = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });
function isDayAndMonth(day: number, at: number): boolean {
  return day >= 1 && day <= LONGEST_MONTH && at >= 1 && at <= MONTHS;
}
/** "Fevereiro não tem dia 31": says what is wrong with a day the calendar does not have. */
export function missingDay(text: string, near: string): string | null {
  const [day = 0, at = 0, year] = text.split("/").map(Number);
  if (!isDayAndMonth(day, at)) return null;
  const full = year && year >= FULL_YEAR ? year : yearOf(near);
  if (day <= new Date(Date.UTC(full, at, 0)).getUTCDate()) return null;
  const name = month.format(new Date(Date.UTC(full, at - 1, 1)));
  const label = name.charAt(0).toUpperCase() + name.slice(1);
  return day === LEAP_DAY
    ? formatMessage(copyPt.ledgerNoLeapDay, label, full)
    : formatMessage(copyPt.ledgerNoSuchDay, label, day);
}
