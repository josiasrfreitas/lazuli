import { toDateOnlyString, type FinanceDatabase } from "./shared.js";
import type { Prisma } from "@lazuli/db";
import { nearestContractUnits } from "@lazuli/domain";
import { badRequest, notFound } from "../../trpc/errors.js";
import { renewalMaterials } from "./renewal-materials.js";

const ISO_DATE_LENGTH = 10;
const renewalInclude = {
  student: { select: { id: true, fullName: true } },
  payer: {
    select: {
      id: true,
      name: true,
      documentType: true,
      documentNumber: true,
      additionalRg: true,
      phone: true,
      email: true,
    },
  },
  orders: {
    where: { kind: "TUITION", deletedAt: null, cancelledAt: null },
    orderBy: { createdAt: "asc" },
    take: 1,
    select: { installmentCount: true, dueDay: true },
  },
} satisfies Prisma.ContractInclude;
type RenewalRow = Prisma.ContractGetPayload<{ include: typeof renewalInclude }>;
type RenewalTerms = {
  id: string;
  updatedAt: Date;
  student: RenewalRow["student"];
  payer: RenewalRow["payer"];
  endsOn: string;
  durationMonths: number;
  monthlyAmountCents: number;
  baseMonthlyAmountCents: number;
  scholarshipPct: number;
  scholarshipAgreement: string | null;
  installmentCount: number;
  dueDay: number;
  material: Awaited<ReturnType<typeof renewalMaterials>>;
  offer: {
    tuitionCeilingCents: number;
    maximumDiscountPct: number;
    /** Null when the contract was registered without that term; it is not zero. */
    punctualityDiscountPct: number | null;
    fixedLateFeeCents?: number | null;
    interestRatePctMonthly: number | null;
    cancellationFeePct: number | null;
  };
};

export async function renewalTerms(
  database: FinanceDatabase,
  { contractId, now = new Date() }: { contractId: string; now?: Date },
): Promise<RenewalTerms> {
  const row = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null, terminatedAt: null },
    include: renewalInclude,
  });
  if (!row) throw notFound("Contrato não encontrado ou encerrado.");
  assertRenewalReady(row);
  const existing = await database.contract.findFirst({
    where: { renewedFromId: row.id, deletedAt: null, terminatedAt: null },
    select: { id: true },
  });
  if (existing) throw badRequest("Este contrato já foi renovado. Consulte os contratos do aluno.");
  return {
    ...projectRenewal(row, await priceLimits(database, row)),
    material: await renewalMaterials(database, {
      contractId: row.id,
      studentId: row.student.id,
      now,
    }),
  };
}

function assertRenewalReady(row: RenewalRow): void {
  if (!row.endsOn || !row.durationMonths || row.monthlyAmountCents === null)
    throw badRequest(
      "Este contrato não tem vigência ou mensalidade registrada. Revise-o no financeiro antes de renovar.",
    );
}

/**
 * Older extensions added installments without updating the stored duration; only then does the
 * registered term tell the months. A term stretched by moving the same installments does not.
 */
function agreedMonths(row: RenewalRow): number {
  const durationMonths = row.durationMonths!;
  const count = row.orders[0]?.installmentCount ?? 0;
  if (count <= durationMonths) return durationMonths;
  if (!row.startsOn || !row.endsOn || row.endsOn <= row.startsOn) return durationMonths;
  const registered = nearestContractUnits({
    start: toDateOnlyString(row.startsOn),
    end: toDateOnlyString(row.endsOn),
  });
  return Math.max(durationMonths, registered);
}

type PriceLimits = Pick<RenewalTerms["offer"], "tuitionCeilingCents" | "maximumDiscountPct">;

/** Reference prices only warn, so a contract without them is compared to the school's. */
async function priceLimits(database: FinanceDatabase, row: RenewalRow): Promise<PriceLimits> {
  const { tuitionCeilingCents, maximumDiscountPct } = row;
  if (tuitionCeilingCents !== null && maximumDiscountPct !== null)
    return { tuitionCeilingCents, maximumDiscountPct: Number(maximumDiscountPct) };
  const settings = await database.financeSettings.findUnique({ where: { id: "singleton" } });
  const school = settings ?? { tuitionCeilingCents: null, maximumDiscountPct: null };
  const ceiling = tuitionCeilingCents ?? school.tuitionCeilingCents;
  const discount = maximumDiscountPct ?? school.maximumDiscountPct;
  if (ceiling === null || discount === null)
    throw badRequest("Configure os ajustes financeiros antes de renovar.");
  return { tuitionCeilingCents: ceiling, maximumDiscountPct: Number(discount) };
}

const percent = (value: Prisma.Decimal | null): number | null =>
  value === null ? null : Number(value);

function projectRenewal(row: RenewalRow, limits: PriceLimits): Omit<RenewalTerms, "material"> {
  const durationMonths = agreedMonths(row);
  return {
    id: row.id,
    updatedAt: row.updatedAt,
    student: row.student,
    payer: row.payer,
    endsOn: row.endsOn!.toISOString().slice(0, ISO_DATE_LENGTH),
    durationMonths,
    monthlyAmountCents: row.monthlyAmountCents!,
    baseMonthlyAmountCents: row.baseMonthlyAmountCents ?? row.monthlyAmountCents!,
    scholarshipPct: Number(row.scholarshipPct),
    scholarshipAgreement: row.scholarshipAgreement,
    // A restructured schedule may be empty or longer than its months; a new contract cannot.
    installmentCount: Math.min(row.orders[0]?.installmentCount || durationMonths, durationMonths),
    dueDay: row.orders[0]?.dueDay ?? row.endsOn!.getUTCDate(),
    offer: {
      ...limits,
      punctualityDiscountPct: percent(
        row.standardPunctualityDiscountPct ?? row.punctualityDiscountPct,
      ),
      fixedLateFeeCents: row.fixedLateFeeCents,
      interestRatePctMonthly: percent(row.interestRatePctMonthly),
      cancellationFeePct: percent(row.cancellationFeePct),
    },
  };
}
