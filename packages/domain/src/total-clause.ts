import type { StudentContractPreviewInput } from "./student-contract-preview.js";

/** One installment of a course agreed by its total: what is asked for it, and when. */
export type TuitionInstallment = { dueDate: string; cents: number };
export type TotalClause = {
  text: string;
  /** Told apart by a table when the installments are not all the same, a month from each other. */
  schedule?: { header: string[]; rows: string[][] };
  /** What comes after the table. */
  rest?: string;
};
type Words = { money: (cents: number) => string; date: (iso: string) => string };

const UNITS =
  "zero uma duas três quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove".split(
    " ",
  );
const TENS = "_ _ vinte trinta quarenta cinquenta sessenta setenta oitenta noventa".split(" ");
const TEN = 10;
const HUNDRED = 100;
/** Installments are feminine: "duas", "vinte e uma". */
export function countInWords(count: number): string {
  if (count < UNITS.length) return UNITS[count] ?? String(count);
  if (count >= HUNDRED) return String(count);
  const unit = count % TEN;
  const tens = TENS[Math.floor(count / TEN)] ?? "";
  return unit === 0 ? tens : `${tens} e ${UNITS[unit]}`;
}

/** The same day of each next month, held back by the short ones. */
function areMonthly(schedule: readonly TuitionInstallment[]): boolean {
  const [year = 0, month = 0, day = 0] = (schedule[0]?.dueDate ?? "").split("-").map(Number);
  return schedule.every(({ dueDate }, index) => {
    const last = new Date(Date.UTC(year, month + index, 0)).getUTCDate();
    const due = new Date(Date.UTC(year, month - 1 + index, Math.min(day, last)));
    return due.toISOString().startsWith(dueDate);
  });
}

type Discounts = {
  /** Off each installment whatever the day; null while they do not all have the same one. */
  fixed: number | null;
  punctual: number;
};
function discountsOf(input: StudentContractPreviewInput): Discounts {
  const fixed = input.fixedDiscountCents ?? 0;
  const net = Math.max(0, (input.nominalMonthlyCents ?? 0) - fixed);
  return {
    fixed: input.fixedDiscountVaries ? null : fixed,
    punctual: Math.max(0, net - (input.onTimeMonthlyCents ?? net)),
  };
}

function priceWords(
  { total, count, fixed }: { total: number; count: number; fixed: number | null },
  { money }: Words,
): string {
  if (!fixed) return `§3º - O valor total do curso é de ${money(total)}`;
  const each = count === 1 ? "" : " em cada parcela";
  return `§3º - O valor total do curso é de ${money(total + fixed * count)}, com desconto fixo de ${money(fixed)}${each}, ficando em ${money(total)}`;
}
function lateWords(punctual: number, { count, money }: Words & { count: number }): string {
  const paid = count === 1 ? "se a parcela for paga até" : "em cada parcela paga até";
  const discount = `Será concedido desconto de pontualidade, de caráter condicional, de ${money(punctual)} ${paid} a data do vencimento. `;
  return `${punctual > 0 ? discount : ""}Em caso de atraso, ${punctual > 0 ? "além da perda do desconto, " : ""}incidem multa moratória de 2%, juros de 1% ao mês e correção monetária pelo IPC.`;
}

/**
 * Clause II, §3º, of a course agreed by its total. Every word of it is in this file, so the school
 * can change the text in one place.
 */
export function totalClause(input: StudentContractPreviewInput, words: Words): TotalClause | null {
  const schedule = input.tuitionSchedule;
  const [first] = schedule ?? [];
  if (!schedule || !first || input.fullScholarship) return null;
  const { money, date } = words;
  const count = schedule.length;
  const total = schedule.reduce((sum, { cents }) => sum + cents, 0);
  const { fixed, punctual } = discountsOf(input);
  const price = priceWords({ total, count, fixed }, words);
  const late = lateWords(punctual, { ...words, count });
  if (count === 1)
    return {
      text: `${price}, a ser pago em parcela única, com vencimento em ${date(first.dueDate)}. ${late}`,
    };
  const times = `${count} (${countInWords(count)}) parcelas`;
  if (schedule.every(({ cents }) => cents === first.cents) && areMonthly(schedule))
    return {
      text: `${price}, dividido em ${times} iguais e sucessivas de ${money(first.cents)} cada, a primeira com vencimento em ${date(first.dueDate)} e as demais no mesmo dia dos meses subsequentes. ${late}`,
    };
  return {
    text: `${price}, a ser pago em ${times}, conforme o cronograma abaixo:`,
    schedule: {
      header: ["PARCELA", "VALOR", "VENCIMENTO"],
      rows: schedule.map(({ cents, dueDate }, index) => [
        `${index + 1}/${count}`,
        money(cents),
        date(dueDate),
      ]),
    },
    rest: late,
  };
}
