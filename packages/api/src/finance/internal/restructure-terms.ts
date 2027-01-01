import type { Prisma } from "@lazuli/db";
import { priceAfterDiscountCents } from "@lazuli/domain";
import {
  tuitionFloorCents,
  type ContractTermsPatch,
  type ContractRestructurePreview,
} from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import type { FinanceDatabase } from "./shared.js";

export const termsSelect = {
  tuitionCeilingCents: true,
  maximumDiscountPct: true,
  monthlyAmountCents: true,
  baseMonthlyAmountCents: true,
  scholarshipPct: true,
  scholarshipAgreement: true,
  punctualityDiscountPct: true,
  standardPunctualityDiscountPct: true,
  interestRatePctMonthly: true,
  cancellationFeePct: true,
  fixedLateFeeCents: true,
  fixedDiscountCents: true,
  pricedByTotal: true,
} satisfies Prisma.ContractSelect;

type Row = Prisma.ContractGetPayload<{ select: typeof termsSelect }>;
type Terms = {
  [Field in keyof Row]: Row[Field] extends Prisma.Decimal | null
    ? number | Extract<Row[Field], null>
    : Row[Field];
};
type TermsChange = { before: Terms; after: Terms };

function percent(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

function project(row: Row): Terms {
  return {
    tuitionCeilingCents: row.tuitionCeilingCents,
    maximumDiscountPct: percent(row.maximumDiscountPct),
    monthlyAmountCents: row.monthlyAmountCents,
    baseMonthlyAmountCents: row.baseMonthlyAmountCents,
    scholarshipPct: Number(row.scholarshipPct),
    scholarshipAgreement: row.scholarshipAgreement,
    punctualityDiscountPct: percent(row.punctualityDiscountPct),
    standardPunctualityDiscountPct: percent(row.standardPunctualityDiscountPct),
    interestRatePctMonthly: percent(row.interestRatePctMonthly),
    cancellationFeePct: percent(row.cancellationFeePct),
    fixedLateFeeCents: row.fixedLateFeeCents,
    fixedDiscountCents: row.fixedDiscountCents,
    pricedByTotal: row.pricedByTotal,
  };
}

export async function readContractTerms(
  database: FinanceDatabase,
  contractId: string,
): Promise<Terms> {
  const row = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: termsSelect,
  });
  if (!row) throw notFound("Contrato não encontrado.");
  return project(row);
}

const FULL_SCHOLARSHIP = 100;
function agreedBase(after: Terms, patch: ContractTermsPatch): number {
  if (after.scholarshipPct > 0 && patch.monthlyAmountCents !== undefined)
    throw badRequest("Informe a mensalidade antes da bolsa.");
  const base =
    patch.baseMonthlyAmountCents ??
    patch.monthlyAmountCents ??
    after.baseMonthlyAmountCents ??
    after.monthlyAmountCents;
  if (!base) throw badRequest("Informe a mensalidade base.");
  return base;
}

function revisePrice(after: Terms, patch: ContractTermsPatch): void {
  const base = agreedBase(after, patch);
  const charged = priceAfterDiscountCents(base, after.scholarshipPct);
  if (charged === 0 && after.scholarshipPct < FULL_SCHOLARSHIP)
    throw badRequest("A bolsa parcial deve manter pelo menos um centavo.");
  if (patch.monthlyAmountCents !== undefined && charged !== patch.monthlyAmountCents)
    throw badRequest("Confira o valor líquido da mensalidade.");
  after.baseMonthlyAmountCents = base;
  after.monthlyAmountCents = charged;
}

function reviseScholarship(after: Terms, patch: ContractTermsPatch): void {
  if (after.scholarshipPct > 0) {
    if (!after.scholarshipAgreement?.trim()) throw badRequest("Informe o motivo da bolsa.");
    if (patch.punctualityDiscountPct)
      throw badRequest("A bolsa não acumula desconto de pontualidade.");
    after.punctualityDiscountPct = patch.punctualityDiscountPct === null ? null : 0;
  } else {
    if (patch.scholarshipAgreement) throw badRequest("Informe o percentual da bolsa.");
    after.scholarshipAgreement = null;
    if (patch.scholarshipPct === 0 && patch.punctualityDiscountPct === undefined)
      after.punctualityDiscountPct =
        after.standardPunctualityDiscountPct ?? after.punctualityDiscountPct;
  }
}

/**
 * A contract created with a full scholarship has a price and no tuition. Charged again without one,
 * it would have no amounts or dates to be read by, and nobody but staff can say which they are.
 */
export async function assertTuitionPosted(
  database: FinanceDatabase,
  { contractId, terms: { before, after } }: { contractId: string; terms: TermsChange },
): Promise<void> {
  if (before.scholarshipPct !== FULL_SCHOLARSHIP || after.scholarshipPct === FULL_SCHOLARSHIP)
    return;
  const unposted = await database.contract.count({
    where: {
      id: contractId,
      // Imported contracts are read without one, so they still change freely.
      commandId: { not: null },
      orders: { none: { kind: "TUITION", deletedAt: null } },
    },
  });
  if (unposted > 0)
    throw badRequest(
      "Este contrato tem bolsa integral e ainda não tem mensalidade lançada. Antes de tirar ou diminuir a bolsa, use “Lançar cobrança” para lançar as mensalidades desta matrícula, com valor e vencimento.",
    );
}

export type FloorWarning = { code: "BELOW_FLOOR"; baseCents: number; floorCents: number };
const PRICE_FIELDS = [
  "baseMonthlyAmountCents",
  "tuitionCeilingCents",
  "maximumDiscountPct",
] as const;

/** Staff may agree on less than the school's minimum, as at creation, once they have seen it. */
export function floorWarning({ before, after }: TermsChange): FloorWarning[] {
  if (PRICE_FIELDS.every((field) => before[field] === after[field])) return [];
  const { baseMonthlyAmountCents: baseCents, tuitionCeilingCents, maximumDiscountPct } = after;
  if (baseCents === null || tuitionCeilingCents === null || maximumDiscountPct === null) return [];
  const floorCents = tuitionFloorCents(tuitionCeilingCents, maximumDiscountPct);
  return baseCents < floorCents ? [{ code: "BELOW_FLOOR", baseCents, floorCents }] : [];
}

export function previewTerms(
  row: Row,
  operations: ContractRestructurePreview["operations"],
): TermsChange {
  const before = project(row);
  const changes = operations.filter((operation) => operation.type === "SET_TERMS");
  if (changes.length > 1) throw badRequest("Informe as condições do contrato uma única vez.");
  const { terms: patch, scope } = changes[0] ?? {};
  if (!patch) return { before, after: before };
  const after = applyTerms(before, patch);
  // Extending today's terms to every installment is a change too; the plan checks that one.
  if (scope === "UPCOMING" && JSON.stringify(before) === JSON.stringify(after))
    throw badRequest("Altere ao menos uma condição do contrato.");
  return { before, after };
}

/** Left behind, the discount given back after a scholarship would return as a term by itself. */
function clearStandardDiscount(after: Terms, patch: ContractTermsPatch): void {
  if (patch.punctualityDiscountPct === null && patch.standardPunctualityDiscountPct === undefined)
    after.standardPunctualityDiscountPct = null;
}

/** None at all and a discount of zero are the same contract. */
function clearFixedDiscount(after: Terms, before: Terms): void {
  if (!after.fixedDiscountCents)
    after.fixedDiscountCents = before.fixedDiscountCents ? null : before.fixedDiscountCents;
}

function applyTerms(before: Terms, patch: ContractTermsPatch): Terms {
  const after = { ...before };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) Object.assign(after, { [key]: value });
  }
  if (
    patch.scholarshipPct !== undefined ||
    patch.baseMonthlyAmountCents !== undefined ||
    patch.monthlyAmountCents !== undefined
  )
    revisePrice(after, patch);
  if (
    patch.scholarshipPct !== undefined ||
    patch.scholarshipAgreement !== undefined ||
    patch.punctualityDiscountPct !== undefined
  )
    reviseScholarship(after, patch);
  clearStandardDiscount(after, patch);
  clearFixedDiscount(after, before);
  return after;
}
