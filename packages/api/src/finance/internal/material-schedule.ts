import { materialFinalPriceQuote } from "@lazuli/domain";
import { materialDueDatesInPeriod, type ContractMaterialInput } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { Prisma } from "@lazuli/db";
import type { FinanceDatabase } from "./shared.js";

/** Receivables planned for a material purchase: amounts, methods and card fees per line. */

const MAX_DATABASE_INTEGER_CENTS = 2_147_483_647;

/** Amounts of the receivables: the agreed split, or an even split with the remainder last. */
export function receivableAmounts(
  material: ContractMaterialInput,
  receivableCents: number,
): number[] {
  if (receivableCents <= 0) return [];
  const count = material.schedule?.length ?? 1;
  if (count > receivableCents) throw badRequest("Cada parcela deve ter pelo menos um centavo.");
  const schedule = material.schedule;
  if (schedule?.every((line) => line.amountCents !== undefined)) {
    const custom = schedule.map((line) => line.amountCents ?? 0);
    if (custom.reduce((sum, amount) => sum + amount, 0) !== receivableCents)
      throw badRequest("A soma das parcelas deve ser igual ao valor do material.");
    return custom;
  }
  const unit = Math.floor(receivableCents / count);
  return Array.from({ length: count }, (_slot, index) =>
    index === count - 1 ? receivableCents - unit * index : unit,
  );
}

export function assertScheduleInPeriod(
  material: ContractMaterialInput,
  {
    firstDueDate,
    period,
  }: { firstDueDate: string; period: { start?: string; end?: string } | undefined },
): void {
  if (
    material.schedule &&
    period &&
    !materialDueDatesInPeriod(material.schedule, {
      firstDueDate,
      startsOn: period.start,
      endsOn: period.end,
    })
  )
    throw badRequest("Confira a ordem dos vencimentos e a vigência do contrato.");
}

type ScheduleMethod = { code: string; allowsExternalInstallments: boolean };
type ScheduleLine = NonNullable<ContractMaterialInput["schedule"]>[number];

export async function scheduleMethods(
  database: FinanceDatabase,
  material: ContractMaterialInput,
): Promise<ScheduleMethod[]> {
  if (!material.schedule) return [];
  return database.paymentMethod.findMany({
    where: {
      active: true,
      deletedAt: null,
      code: { in: material.schedule.flatMap((line) => (line.method ? [line.method] : [])) },
    },
    select: { code: true, allowsExternalInstallments: true },
  });
}

export type PlannedTerms = {
  plannedMethod?: string;
  plannedExternalInstallments?: number;
  plannedCardFeePct?: number;
  plannedCardFeeCents?: number;
};

/** The method, card installments and fee agreed for one receivable, when it was planned. */
export function plannedTerms(
  line: ScheduleLine | undefined,
  {
    amountCents,
    methods,
    rates,
  }: { amountCents: number; methods: ScheduleMethod[]; rates: Record<string, number> },
): PlannedTerms {
  if (!line) return {};
  // Without a method the line is only a due date and an amount: nothing is charged on top.
  if (!line.method)
    return { plannedExternalInstallments: 1, plannedCardFeePct: 0, plannedCardFeeCents: 0 };
  const method = methods.find((entry) => entry.code === line.method);
  if (!method || (!method.allowsExternalInstallments && line.externalInstallments !== 1))
    throw badRequest("Confira a forma de pagamento e as parcelas de crédito previstas.");
  const rate =
    line.cardFeePct ??
    (method.allowsExternalInstallments ? rates[String(line.externalInstallments)] : 0);
  if (rate === undefined)
    throw badRequest("Configure a taxa de cartão para este parcelamento nos ajustes financeiros.");
  const fee =
    materialFinalPriceQuote({ cashCents: amountCents, cardFeePct: rate }).totalCents - amountCents;
  if (line.externalInstallments > amountCents + fee)
    throw badRequest("Cada parcela de crédito deve ter pelo menos um centavo.");
  return {
    plannedMethod: line.method,
    plannedExternalInstallments: line.externalInstallments,
    plannedCardFeePct: rate,
    plannedCardFeeCents: fee,
  };
}

/** A planned schedule charges the student the receivables plus each one's card fee. */
export function withScheduleFees(
  sale: Prisma.MaterialOrderCreateWithoutOrderInput,
  {
    receivableCents,
    installments,
  }: { receivableCents: number; installments: { plannedCardFeeCents?: number }[] },
): void {
  const fees = installments.reduce((sum, line) => sum + (line.plannedCardFeeCents ?? 0), 0);
  if (receivableCents + fees > MAX_DATABASE_INTEGER_CENTS)
    throw badRequest("O valor total do material supera o limite permitido.");
  sale.chargedAmountCents = receivableCents + fees;
  sale.quotedInstallmentCents = receivableCents + fees;
  sale.cardFeeCents = fees;
}
