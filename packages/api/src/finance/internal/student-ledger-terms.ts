import { termOf } from "@lazuli/domain/student-ledger";
import { Prisma } from "@lazuli/db/prisma";
import type { LedgerCharge, LedgerEnrollment } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { keptTerms, storedTermsSchema, type InstallmentTerms } from "./installment-terms.js";
import { chargedTerms, termsBase } from "./student-ledger-charge.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { chargeTitle } from "./student-ledger-facts.js";
import { moneyBRL } from "./shared.js";

const PERCENT = 100;
const PCT_PRECISION = 10_000;
type Priced = { charge: LedgerCharge; enrollment: LedgerEnrollment | undefined };

/** Money of a term as the percentage it is stored in, over what the charge is worth. */
export function percentOf(cents: number | null, baseCents: number): number | null {
  if (cents === null || cents === 0) return cents;
  if (baseCents <= 0) return 0;
  return Math.round((cents / baseCents) * PERCENT * PCT_PRECISION) / PCT_PRECISION;
}

/** Why the terms do not fit what they are over, and what to change; null when they do. */
export function termsProblem({
  cents,
  terms: { discount, punctuality, interest },
}: {
  cents: number;
  terms: Record<"discount" | "punctuality" | "interest", number | null>;
}): string | null {
  const [fixed, onTime, monthly] = [discount ?? 0, punctuality ?? 0, interest ?? 0];
  const amount = moneyBRL(cents);
  if (fixed > cents)
    return `o desconto de ${moneyBRL(fixed)} é maior que o valor de ${amount}. Diminua o desconto.`;
  const base = termsBase(cents, fixed);
  if (onTime > base)
    return fixed > 0 && fixed < cents
      ? `o desconto fixo de ${moneyBRL(fixed)} com o desconto em dia de ${moneyBRL(onTime)} passa do valor de ${amount}. Diminua um dos dois.`
      : `o desconto em dia de ${moneyBRL(onTime)} é maior que o valor de ${amount}. Diminua o desconto em dia.`;
  if (monthly > base)
    return `os juros de ${moneyBRL(monthly)} por mês são maiores que os ${moneyBRL(base)} a pagar. Diminua os juros.`;
  return null;
}

/**
 * Undoing brings back the entries that one fixed discount took the place of: over a fixed one the
 * discount for paying on time would count as well, and less would be owed than before the change.
 */
async function returnDiscount(
  { database, actor, now, reverting }: LedgerContext,
  { cents, title, where }: { cents: number; title: string | null; where: DiscountRows },
): Promise<boolean> {
  if (!reverting) return false;
  const gone = await database.installmentAdjustment.findMany({
    where: { ...where, deletedAt: { not: null } },
    select: { id: true, amountCents: true, role: true, title: true, updatedAt: true },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
  });
  // What one save replaced was taken out at the same instant, and nothing writes on it after that.
  const found = [...new Set(gone.map(({ updatedAt }) => updatedAt.getTime()))]
    .map((at) => gone.filter(({ updatedAt }) => updatedAt.getTime() === at))
    .find(
      (rows) =>
        rows.reduce((sum, row) => sum - row.amountCents, 0) === cents &&
        (rows.findLast((row) => row.title !== null)?.title ?? null) === title,
    );
  if (!found?.some(({ role }) => role === null)) return false;
  await database.installmentAdjustment.updateMany({
    where: { ...where, deletedAt: null },
    data: { deletedAt: now, updatedById: actor.id },
  });
  await database.installmentAdjustment.updateMany({
    where: { id: { in: found.map(({ id }) => id) }, deletedAt: { not: null } },
    data: { deletedAt: null, updatedById: actor.id },
  });
  return true;
}

const discountOf = (priced: Priced | null): number => (priced && termOf(priced, "discount")) ?? 0;
type DiscountRows = Prisma.InstallmentAdjustmentWhereInput;
/** The discount for any day lowers the charge itself, before every other term. */
async function writeDiscount(
  context: LedgerContext,
  input: { charge: LedgerCharge; discount: number; before: Priced | null },
): Promise<void> {
  const { database, actor } = context;
  const { charge, discount, before } = input;
  const change = discount - discountOf(before);
  const title = charge.discountTitle ?? null;
  const where = {
    installmentId: charge.id,
    OR: [
      { role: "FIXED_DISCOUNT" },
      // Read as a discount of the charge, whoever wrote it: older screens and the import.
      {
        role: null,
        paymentAllocationId: null,
        chargeOnly: false,
        type: { in: ["DISCOUNT", "CORRECTION"] },
        amountCents: { lt: 0 },
      },
    ],
  } satisfies DiscountRows;
  if (change > 0 && (await returnDiscount(context, { cents: discount, title, where }))) return;
  if (change !== 0) await replaceDiscount(context, { charge, change, where });
  // Only on what is still there: what was taken out keeps the name it had.
  if (before && before.charge.discountTitle !== charge.discountTitle)
    await database.installmentAdjustment.updateMany({
      where: { ...where, deletedAt: null },
      data: { title, updatedById: actor.id },
    });
}

async function replaceDiscount(
  { database, actor, now, text }: LedgerContext,
  { charge, change, where }: { charge: LedgerCharge; change: number; where: DiscountRows },
): Promise<void> {
  const found = await database.installmentAdjustment.findMany({
    where,
    select: { id: true, amountCents: true, role: true },
  });
  const fixed = found.filter(({ role }) => role !== null);
  const left = fixed.reduce((sum, row) => sum + row.amountCents, -change);
  // They stay as they are while the discount only grows.
  const rows = left > 0 ? found : fixed;
  const amountCents = rows.reduce((sum, row) => sum + row.amountCents, -change);
  await database.installmentAdjustment.updateMany({
    where: { id: { in: rows.map(({ id }) => id) } },
    data: { deletedAt: now, updatedById: actor.id },
  });
  if (amountCents === 0) return;
  await database.installmentAdjustment.create({
    data: {
      installmentId: charge.id,
      type: "DISCOUNT",
      role: "FIXED_DISCOUNT",
      amountCents,
      title: charge.discountTitle ?? null,
      reason: text,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
}

type LateTerms = Record<"lateFee" | "interest" | "punctuality", number | null>;
const lateTermsOf = ({ charge, enrollment }: Priced): LateTerms => ({
  lateFee: termOf({ charge, enrollment }, "lateFee"),
  interest: termOf({ charge, enrollment }, "interest"),
  punctuality: termOf({ charge, enrollment }, "punctuality"),
});

type ContractTerms = {
  interestPct: number | null;
  punctualityPct: number | null;
  lateFeeCents: number | null;
};
async function contractTerms(
  { database, studentId }: LedgerContext,
  { charge, enrollment }: Priced,
): Promise<ContractTerms | null> {
  if (charge.kind !== "TUITION" || !enrollment) return null;
  const contract = await database.contract.findFirst({
    where: { studentId, OR: [{ id: enrollment.id }, { registrationId: enrollment.id }] },
    select: {
      interestRatePctMonthly: true,
      punctualityDiscountPct: true,
      fixedLateFeeCents: true,
    },
  });
  return (
    contract && {
      interestPct: contract.interestRatePctMonthly?.toNumber() ?? null,
      punctualityPct: contract.punctualityDiscountPct?.toNumber() ?? null,
      lateFeeCents: contract.fixedLateFeeCents,
    }
  );
}

/** The amount and the fixed discount as they were just written, with the terms it had before. */
async function writtenOf(
  { database }: LedgerContext,
  installmentId: string,
): Promise<{ nominal: { cents: number; discountCents: number }; before: ContractTerms | null }> {
  const { amountCents, agreedTerms, adjustments } = await database.installment.findUniqueOrThrow({
    where: { id: installmentId },
    select: {
      amountCents: true,
      agreedTerms: true,
      adjustments: {
        where: { deletedAt: null, role: "FIXED_DISCOUNT" },
        select: { amountCents: true },
      },
    },
  });
  const known = agreedTerms === null ? null : storedTermsSchema.parse(agreedTerms);
  return {
    nominal: {
      cents: amountCents,
      discountCents: -adjustments.reduce((sum, row) => sum + row.amountCents, 0),
    },
    before: known && {
      interestPct: known.interestRatePctMonthly,
      punctualityPct: known.punctualityDiscountPct,
      lateFeeCents: known.fixedLateFeeCents,
    },
  };
}

const sameLateTerms = (left: LateTerms, right: LateTerms): boolean =>
  left.lateFee === right.lateFee &&
  left.interest === right.interest &&
  left.punctuality === right.punctuality;

type RateSource = { rates: ContractTerms; money: LateTerms };
/** The exact rate while the money still says the same, as the page previews it. */
function ratesOf(
  { interest, punctuality }: LateTerms,
  input: { sources: RateSource[]; interestBase: number; punctualityBase: number },
): Omit<InstallmentTerms, "fixedLateFeeCents"> {
  const { sources, interestBase, punctualityBase } = input;
  const monthly = sources.find(({ money }) => money.interest === interest);
  const onTime = sources.find(({ money }) => money.punctuality === punctuality);
  return {
    interestRatePctMonthly: monthly?.rates.interestPct ?? percentOf(interest, interestBase),
    punctualityDiscountPct: onTime?.rates.punctualityPct ?? percentOf(punctuality, punctualityBase),
  };
}

/** Writes what one charge has agreed. Null keeps it following the contract. */
export async function writeTerms(
  context: LedgerContext,
  { charge, enrollment, discounted }: Priced & { discounted: Priced | null },
): Promise<void> {
  const { database, actor } = context;
  const wanted = lateTermsOf({ charge, enrollment });
  const discount = termOf({ charge, enrollment }, "discount") ?? 0;
  const problem = termsProblem({ cents: charge.cents, terms: { ...wanted, discount } });
  if (problem) throw badRequest(`${chargeTitle(charge)}: ${problem}`);
  await writeDiscount(context, { charge, discount, before: discounted });
  const contract = await contractTerms(context, { charge, enrollment });
  if (!contract) {
    if (wanted.lateFee || wanted.interest || wanted.punctuality)
      throw badRequest(
        `${chargeTitle(charge)}: multa, juros e desconto em dia só valem para mensalidade de contrato.`,
      );
    return;
  }
  const { nominal, before: known } = await writtenOf(context, charge.id);
  const inMoney = (rates: ContractTerms): LateTerms =>
    chargedTerms({ cents: charge.cents, discountCents: discount, nominal }, rates);
  const follows = sameLateTerms(inMoney(contract), wanted);
  const sources = (known ? [known, contract] : [contract]).map((rates) => ({
    rates,
    money: inMoney(rates),
  }));
  const agreed: InstallmentTerms = {
    ...ratesOf(wanted, {
      sources,
      interestBase: termsBase(charge.cents, discount),
      punctualityBase: termsBase(nominal.cents, nominal.discountCents),
    }),
    fixedLateFeeCents: wanted.lateFee,
  };
  await database.installment.update({
    where: { id: charge.id },
    data: { agreedTerms: follows ? Prisma.DbNull : keptTerms(agreed), updatedById: actor.id },
  });
}
