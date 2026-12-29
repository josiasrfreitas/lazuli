import { priceAfterDiscountCents } from "@lazuli/domain";
import type { ContractRestructureConfirm } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { Term, TuitionChange } from "./restructure-schedule.js";
import type { Shift } from "./restructure-shift.js";
import type { previewTerms } from "./restructure-terms.js";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const CENTS_PER_REAL = 100;
const money = (cents: number): string =>
  currency.format(cents / CENTS_PER_REAL).replaceAll("\u00A0", " ");
const dateBR = (date: string): string => date.split("-").toReversed().join("/");

type Removed = TuitionChange["removed"][number];
type Moved = TuitionChange["moved"][number];

/** The amount as the contract lists it: the fixed discount is a condition of its own. */
const listed = (
  cents: number,
  { fixedDiscountCents = 0 }: { fixedDiscountCents?: number | undefined },
): string => money(cents + fixedDiscountCents);

function removalText(line: Removed): string {
  return `Parcela ${line.sequenceNumber} removida: ${dateBR(line.dueDate)}, ${listed(line.amountCents, line)}`;
}

function moveText(line: Moved, materialName: string | null): string {
  const changes: string[] = [];
  if (line.dueDate !== line.resultingDueDate)
    changes.push(`vencimento de ${dateBR(line.dueDate)} para ${dateBR(line.resultingDueDate)}`);
  if (line.nominalChangeCents !== 0)
    changes.push(
      `valor de ${listed(line.amountCents, line)} para ${listed(line.resultingAmountCents, line)}`,
    );
  const name = materialName ? `${materialName}, parcela` : "Parcela";
  return `${name} ${line.sequenceNumber}: ${changes.join(" e ")}`;
}

function installmentTexts(tuition: TuitionChange[]): string[] {
  return tuition.flatMap(({ moved, removed, added, materialName }) => [
    ...moved.map((line) => moveText(line, materialName)),
    ...removed.map((line) => removalText(line)),
    ...added.map(
      (line) =>
        `Parcela ${line.sequenceNumber} criada: ${dateBR(line.dueDate)}, ${listed(line.amountCents, line)}`,
    ),
  ]);
}

type Agreed = ReturnType<typeof previewTerms>["before"];
type Named = Exclude<keyof Agreed, "scholarshipAgreement" | "pricedByTotal">;
const TERMS: [Named, string][] = [
  ["baseMonthlyAmountCents", "Mensalidade antes da bolsa"],
  ["monthlyAmountCents", "Mensalidade"],
  ["scholarshipPct", "Bolsa"],
  ["fixedDiscountCents", "Desconto fixo"],
  ["punctualityDiscountPct", "Desconto de pontualidade"],
  ["interestRatePctMonthly", "Juros por mês de atraso"],
  ["fixedLateFeeCents", "Multa por atraso"],
  ["cancellationFeePct", "Multa de desistência"],
  ["tuitionCeilingCents", "Teto da mensalidade"],
  ["maximumDiscountPct", "Desconto máximo"],
  ["standardPunctualityDiscountPct", "Pontualidade padrão da escola"],
];
const OF_TUITION = new Set<Named>(["punctualityDiscountPct", "interestRatePctMonthly"]);
const PERCENT_DIGITS = 4;
type AgreedTerms = { before: Agreed; after: Agreed };

/** A percentage of the tuition in reais, as it is agreed; null when it is not one. */
function inReais(terms: Agreed, name: Named): string | null {
  const value = terms[name];
  const base = Math.max(0, (terms.monthlyAmountCents ?? 0) - (terms.fixedDiscountCents ?? 0));
  return OF_TUITION.has(name) && value !== null && base > 0
    ? money(base - priceAfterDiscountCents(base, value))
    : null;
}
function valueOf(terms: Agreed, name: Named): string {
  const value = terms[name];
  if (value === null) return "não combinado";
  if (name.endsWith("Cents")) return money(value);
  const percent = `${value.toLocaleString("pt-BR", { maximumFractionDigits: PERCENT_DIGITS })}%`;
  const reais = inReais(terms, name);
  if (reais === null) return percent;
  // Over the average of a total, the percentage says nothing about any installment.
  return terms.pricedByTotal ? reais : `${reais} (${percent})`;
}

/** Whether staff would read another value: the same reais over another amount are the same term. */
function changedTerm({ before, after }: AgreedTerms, name: Named): boolean {
  if (before[name] === after[name]) return false;
  const reais = inReais(before, name);
  if (reais !== null && reais === inReais(after, name)) return false;
  // Without a scholarship it is the monthly amount, told once.
  return name !== "baseMonthlyAmountCents" || before.scholarshipPct > 0 || after.scholarshipPct > 0;
}

/** Each condition that became another, in reais where it is agreed in reais. */
function termsTexts(terms: AgreedTerms): string[] {
  const { before, after } = terms;
  const labelOf = (name: Named, label: string): string =>
    name === "monthlyAmountCents" && after.pricedByTotal ? "Média das parcelas" : label;
  const lines = TERMS.filter(([name]) => changedTerm(terms, name)).map(
    ([name, label]) =>
      `${labelOf(name, label)} de ${valueOf(before, name)} para ${valueOf(after, name)}`,
  );
  if (before.pricedByTotal !== after.pricedByTotal)
    lines.unshift(
      after.pricedByTotal
        ? "Valor combinado por mês passa a ser pelo total"
        : "Valor combinado pelo total passa a ser por mês",
    );
  // What staff wrote may be long, and it is in the contract.
  return before.scholarshipAgreement === after.scholarshipAgreement
    ? lines
    : [...lines, "Motivo da bolsa alterado"];
}

/** Every date, amount and condition before and after, so staff can find the original ones later. */
export function changesText(
  tuition: TuitionChange[],
  { endsOn, resultingEndsOn, terms }: Term & { terms: AgreedTerms },
): string {
  const term =
    endsOn && resultingEndsOn && endsOn !== resultingEndsOn
      ? [`Término do contrato de ${dateBR(endsOn)} para ${dateBR(resultingEndsOn)}`]
      : [];
  return [...termsTexts(terms), ...installmentTexts(tuition), ...term].join("; ");
}

function shiftText({ movedCount, fromSequenceNumber, months, dueDay }: Shift): string {
  const count = movedCount === 1 ? "1 parcela" : `${movedCount} parcelas`;
  const unit = Math.abs(months) === 1 ? "mês" : "meses";
  const way = months > 0 ? "depois" : "antes";
  const changes = [
    ...(months === 0 ? [] : [`${Math.abs(months)} ${unit} ${way}`]),
    ...(dueDay === null ? [] : [`vencimento no dia ${dueDay}`]),
  ];
  return `${count} a partir da ${fromSequenceNumber}: ${changes.join(", ")}`;
}

/** Staff explain larger changes; one installment moved or removed explains itself. */
export function restructureReason(
  { reason, operations, extendEndsOn }: ContractRestructureConfirm,
  { tuition, shift }: { tuition: TuitionChange[]; shift: Shift | null },
): string {
  if (reason) return reason;
  if (shift && operations.length === 1) return shiftText(shift);
  const small =
    operations.length === 1 && !extendEndsOn && ["MOVE", "REMOVE"].includes(operations[0]!.type);
  const text = small && installmentTexts(tuition).join("; ");
  if (!text) throw badRequest("Informe o motivo do remanejamento.");
  return text;
}
