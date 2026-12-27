const CENTS_PER_REAL = 100;
const DIGIT_BASE = 10;
const CENT_DIGITS = 2;

/** A null value is empty; every integer represents that many centavos. */
export function formatCurrencyCents(cents: number | null): string {
  if (cents === null) return "";
  const whole = Math.floor(cents / CENTS_PER_REAL);
  const fraction = String(cents % CENTS_PER_REAL).padStart(2, "0");
  const integerFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
  return `R$ ${integerFormatter.format(whole)},${fraction}`;
}

/** Extract centavos from typed or pasted text; undefined preserves the current value for invalid input. */
export function parseCurrencyDigits(text: string): number | null | undefined {
  if (!/^(?:R\$\s*)?[\d.,\s]*$/u.test(text.trim())) return undefined;
  const digits = text.replaceAll(/\D/gu, "");
  if (!digits) return null;
  const cents = Number(digits);
  return Number.isSafeInteger(cents) ? cents : undefined;
}

export type WrittenAmount = {
  cents: number;
  /** The text could mean something else, so what was understood has to be shown. */
  doubtful: boolean;
};
const WRITTEN = /^(-?)\s*(?:R\$)?\s*(-?)\s*([\d.,\s]*\d)$/iu;
const SURE_DIGITS = 3;
/**
 * An amount that arrives whole, pasted or filled in, means what is written: "R$ 25" is twenty-five
 * reais. Digits alone are centavos, as when they are typed one by one.
 */
export function readWrittenAmount(text: string): WrittenAmount | null | undefined {
  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const [first] = lines;
  if (!first) return null;
  const match = WRITTEN.exec(first);
  if (!match) return undefined;
  const [, before, after, amount = ""] = match;
  const negative = before === "-" || after === "-";
  const several = lines.length > 1;
  const number = amount.replaceAll(/\s/gu, "");
  if (/^\d+$/u.test(number)) {
    const inReais = negative || /R\$/iu.test(first);
    const cents = Number(number) * (inReais ? CENTS_PER_REAL : 1);
    if (!Number.isSafeInteger(cents)) return undefined;
    return { cents, doubtful: negative || several || (!inReais && number.length < SURE_DIGITS) };
  }
  const { value, doubtful } = readSeparators(number);
  const cents = Math.round(value * CENTS_PER_REAL);
  if (!Number.isSafeInteger(cents)) return undefined;
  return { cents, doubtful: doubtful || negative || several };
}

/** The last separator is the decimal one, unless it is a dot that only groups thousands. */
function readSeparators(number: string): { value: number; doubtful: boolean } {
  if (/^\d{1,3}(?:\.\d{3})+$/u.test(number))
    return { value: Number(number.replaceAll(".", "")), doubtful: false };
  const at = Math.max(number.lastIndexOf(","), number.lastIndexOf("."));
  const whole = number.slice(0, at).replaceAll(/\D/gu, "") || "0";
  const decimals = number.slice(at + 1);
  return { value: Number(`${whole}.${decimals}`), doubtful: decimals.length > CENT_DIGITS };
}

export function appendCurrencyDigit(cents: number | null, digit: string): number | null {
  const next = (cents ?? 0) * DIGIT_BASE + Number(digit);
  return Number.isSafeInteger(next) ? next : cents;
}

export function removeCurrencyDigit(cents: number | null): number | null {
  if (cents === null || cents < DIGIT_BASE) return null;
  return Math.floor(cents / DIGIT_BASE);
}
