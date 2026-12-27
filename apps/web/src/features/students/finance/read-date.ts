import { yearOf } from "@lazuli/domain/student-ledger";
import { parseDateBR } from "~/lib/masks";

const SHORT_DIGITS = 4;
const SHORT_YEAR_DIGITS = 6;
const YEARS_BACK = 10;
const YEARS_AHEAD = 5;

/** A school of today does not write a year like 2302: it is a typing slip until someone says so. */
export function plausible(iso: string, today: string): boolean {
  const distance = yearOf(iso) - yearOf(today);
  return distance >= -YEARS_BACK && distance <= YEARS_AHEAD;
}

/** Accepts 30/08/2026, 30/08/26 and 30/08; the short forms take the year from `near`. */
export function readDate(text: string, near: string): string | null {
  const full = parseDateBR(text);
  if (full) return full;
  const digits = text.replaceAll(/\D/gu, "");
  if (digits.length === SHORT_YEAR_DIGITS)
    return parseDateBR(`${digits.slice(0, SHORT_DIGITS)}20${digits.slice(SHORT_DIGITS)}`);
  if (digits.length === SHORT_DIGITS) return parseDateBR(`${digits}${yearOf(near)}`);
  return null;
}
