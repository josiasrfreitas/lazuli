/* How the blocks write money and months: whole reais on the page, month and year on the axis. */

const CENTS = 100;
const THOUSAND = 1000;
const MILLION = 1_000_000;
const YEAR_DIGITS = 2;

const whole = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});
const tick = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const shortMonth = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });
const longMonth = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });

const noon = (month: string): Date => new Date(`${month}-01T12:00:00Z`);

export const reais = (cents: number): string => whole.format(Math.round(cents / CENTS));

export const share = (value: number): string => percent.format(value);

/** A count of people, whole while it counts up. */
export const people = (value: number): string => Math.round(value).toLocaleString("pt-BR");

/** An axis value in reais: exact below a thousand, so small amounts never read "0 mil". */
export function axisMoney(cents: number): string {
  const value = cents / CENTS;
  const size = Math.abs(value);
  if (size >= MILLION) return `${tick.format(value / MILLION)} mi`;
  if (size >= THOUSAND) return `${tick.format(value / THOUSAND)} mil`;
  return tick.format(value);
}

export const monthShort = (month: string): string =>
  shortMonth.format(noon(month)).replace(".", "");

export const monthLong = (month: string): string => longMonth.format(noon(month));

const yearOf = (month: string): string => month.slice(0, month.indexOf("-"));

/** "dez 2026": the month as the tooltip and the table name it. */
export const monthYear = (month: string): string => `${monthShort(month)} ${yearOf(month)}`;

/** January carries its year, so a window across the turn of the year stays readable. */
export function axisMonth(month: string): string {
  const name = monthShort(month);
  return month.endsWith("-01") ? `${name}/${yearOf(month).slice(-YEAR_DIGITS)}` : name;
}

/** Every tick with its year, for a window longer than one year. */
export const axisMonthYear = (month: string): string =>
  `${monthShort(month)}/${yearOf(month).slice(-YEAR_DIGITS)}`;

/** "15/12" from a civil date. */
export function dayMonth(date: string): string {
  const [, month, day] = date.split("-");
  return `${day}/${month}`;
}
