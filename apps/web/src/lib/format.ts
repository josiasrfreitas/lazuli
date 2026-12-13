import copyPt from "../i18n/pt";
/**
 * Presentation formatters shared by the whole app. Money arrives from the BFF in
 * cents and dates as instants; both are rendered in pt-BR / America/São_Paulo so
 * the secretary reads the same values the school works with. Missing data is an
 * em dash — never a fake zero.
 */

const CENTS_PER_UNIT = 100;
const SAO_PAULO_TIME_ZONE = "America/Sao_Paulo";

const brlFormatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const longDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "full",
  timeZone: SAO_PAULO_TIME_ZONE,
});
const percentFormatter = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 0,
});

/** Rendered when a fact is absent (no class, no attendance data, no order). */
export const EM_DASH = "—";

export function formatBRLFromCents(cents: number): string {
  return brlFormatter.format(cents / CENTS_PER_UNIT);
}

export function abbreviatedPersonName(fullName: string): string {
  const [firstName, secondName] = fullName.trim().split(/\s+/u);
  return secondName === undefined ? (firstName ?? "") : `${firstName} ${secondName.charAt(0)}.`;
}

export function pptTeacherLabel(name: string | null): string {
  const teacher = abbreviatedPersonName(name ?? "");
  return teacher ? `PPT/${teacher}` : copyPt.pptTeacherTbd;
}

const NAME_PARTICLES = new Set(["da", "de", "do", "das", "dos", "e"]);

/** First two names for compact student headings; keep particles with the second name. */
export function firstTwoNames(fullName: string): string {
  const parts = fullName.trim().split(/\s+/u).filter(Boolean);
  const second = parts.findIndex(
    (part, index) => index > 0 && !NAME_PARTICLES.has(part.toLocaleLowerCase("pt-BR")),
  );
  return parts.slice(0, second === -1 ? parts.length : second + 1).join(" ");
}

/** e.g. "segunda-feira, 24 de agosto de 2026" — the topbar date. */
export function formatLongDateSaoPaulo(date: Date): string {
  return longDateFormatter.format(date);
}

/** Render a civil date (`yyyy-mm-dd`) as `dd/mm/yyyy` without a time zone conversion. */
export function formatDateOnlyBR(value: string | undefined): string {
  if (!value) return EM_DASH;
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

// en-CA is the locale whose date format is already yyyy-mm-dd.
const dateOnlyFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: SAO_PAULO_TIME_ZONE });

/** The instant's calendar day in São Paulo as `yyyy-mm-dd` (age rules, date inputs). */
export function toDateOnlySaoPaulo(date: Date): string {
  return dateOnlyFormatter.format(date);
}

/** `percent` is a fraction in [0, 1]; null means "sem dados". */
export function formatAttendancePercent(percent: number | null): string {
  return percent === null ? EM_DASH : percentFormatter.format(percent);
}

export { toWhatsAppUrl } from "@lazuli/domain";
