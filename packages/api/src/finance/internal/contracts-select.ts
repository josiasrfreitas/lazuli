import { contractSignature, signatureSelect } from "./signature.js";
import type { Prisma } from "@lazuli/db";
import type { MaterialCoverage } from "@lazuli/db/material-purchases";
import type { MaterialOutlook } from "./upcoming-material.js";
import {
  formatClassScheduleType,
  deriveContractFinancialSummary,
  deriveContractServiceStatus,
  materialSalePaid,
  saoPauloDateOnly,
  type ContractFinancialStatus,
  type ContractFinancialSummary,
  type ContractServiceStatus,
} from "@lazuli/domain";

import { responsibilitySelect, usualTeacherOn } from "../../teachers/responsibility.js";
import { withoutLeftovers } from "./canceled-leftovers.js";
import { remainingAllocationCents } from "./payment-net.js";
import { toDateOnlyString } from "./shared.js";

export type ContractListRow = {
  plannedBooks?: Array<{
    semester: number;
    stageId: string | null;
    name: string | null;
    acquisitionSemester: number | null;
    /** Paid, even partly: a receivable alone only plans the payment. */
    acquired: boolean;
    awaitingPayment: boolean;
  }>;
  renewalPending?: boolean;
  materialDue?: string | null;
  materialOutlook?: MaterialOutlook[];
  id: string;
  payer: { id: string; name: string };
  student: {
    id: string;
    fullName: string;
    placements: Array<{
      stageCode: string;
      classCode: string;
      description?: string;
      modality?: string;
    }>;
  };
  agreedOn: string;
  signature: ReturnType<typeof contractSignature>;
  startsOn: string;
  endsOn: string;
  monthlyAmountCents: number;
  baseMonthlyAmountCents: number;
  scholarshipPct: number;
  scholarshipAgreement: string | null;
  principalAmountCents: number;
  materialAmountCents: number;
  materials: Array<{
    id: string;
    name: string;
    stageIds?: string[];
    paymentLabel?: string;
    totalCents: number;
    count: number;
    installmentCents: number | null;
  }>;
  installmentCount: number;
  paymentProgress: { paid: number; total: number; waived: number; cancelled: number };
  uniformInstallmentAmountCents: number | null;
  firstDueDate: string;
  status: ContractFinancialStatus;
  /** "Vencido hoje" of tuition, fee and books, as on the student page. Only the lists read it. */
  overdueTodayCents?: number;
  financialSummary: ContractFinancialSummary;
  serviceStatus: ContractServiceStatus;
};

export const contractSelect = {
  id: true,
  commandFingerprint: true,
  plannedBooks: {
    orderBy: { semester: "asc" },
    select: {
      semester: true,
      stageId: true,
      acquisitionSemester: true,
      stage: { select: { name: true } },
    },
  },
  terminatedAt: true,
  agreedOn: true,
  ...signatureSelect,
  startsOn: true,
  endsOn: true,
  monthlyAmountCents: true,
  baseMonthlyAmountCents: true,
  scholarshipPct: true,
  scholarshipAgreement: true,
  payer: { select: { id: true, name: true } },
  student: {
    select: {
      id: true,
      fullName: true,
      enrollments: {
        where: { deletedAt: null },
        select: {
          entryDate: true,
          exitDate: true,
          class: {
            select: {
              portalClassName: true,
              scheduleType: true,
              ...responsibilitySelect,
            },
          },
          progressRecords: {
            where: { deletedAt: null, endDate: null },
            select: { stage: { select: { internalCode: true, name: true } } },
          },
        },
      },
    },
  },
  orders: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      kind: true,
      material: { include: { items: { orderBy: { position: "asc" } } } },
      principalAmountCents: true,
      installmentCount: true,
      firstDueDate: true,
      cancelledAt: true,
      installments: {
        where: { deletedAt: null },
        orderBy: { sequenceNumber: "asc" },
        select: {
          id: true,
          plannedMethod: true,
          plannedCardFeeCents: true,
          plannedCardFeePct: true,
          plannedExternalInstallments: true,
          sequenceNumber: true,
          amountCents: true,
          dueDate: true,
          waivedAt: true,
          adjustments: {
            where: { deletedAt: null },
            select: {
              amountCents: true,
              renegotiationId: true,
              role: true,
              reason: true,
              paymentAllocationId: true,
            },
          },
          allocations: {
            where: { deletedAt: null, paymentEntry: { deletedAt: null } },
            select: {
              id: true,
              amountCents: true,
              reversals: {
                where: { deletedAt: null, reversal: { deletedAt: null } },
                select: { amountCents: true, reversal: { select: { kind: true } } },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.ContractSelect;

export type SelectedContract = Prisma.ContractGetPayload<{ select: typeof contractSelect }>;

/** First name and the second name's initial, as in the compact class labels. */
function shortTeacherName(fullName: string): string {
  const [first, second] = fullName.trim().split(/\s+/u);
  return second ? `${first} ${second.charAt(0)}.` : (first ?? "");
}

function academicPlacements(
  student: SelectedContract["student"],
  now: Date,
): ContractListRow["student"]["placements"] {
  const today = saoPauloDateOnly(now);
  const responsibilityDate = new Date(today);
  return student.enrollments
    .filter(
      (enrollment) =>
        toDateOnlyString(enrollment.entryDate) <= today &&
        (enrollment.exitDate === null || toDateOnlyString(enrollment.exitDate) > today),
    )
    .flatMap((enrollment) => {
      const teacher = usualTeacherOn(enrollment.class, responsibilityDate);
      return enrollment.progressRecords.map(({ stage }) => ({
        description: `${teacher ? shortTeacherName(teacher.name) : "Sem professor"} · ${stage.internalCode}`,
        stageCode: stage.internalCode,
        classCode: enrollment.class.portalClassName,
        modality: formatClassScheduleType(enrollment.class.scheduleType),
      }));
    });
}

function uniformInstallmentAmount(order: SelectedContract["orders"][number]): number | null {
  const firstAmount = order.installments[0]
    ? renegotiatedInstallmentAmount(order.installments[0])
    : null;
  return order.installments.length === order.installmentCount &&
    order.installments.every((row) => renegotiatedInstallmentAmount(row) === firstAmount)
    ? firstAmount
    : null;
}

export function renegotiatedInstallmentAmount(row: {
  amountCents: number;
  adjustments: { amountCents: number; renegotiationId?: string | null }[];
}): number {
  return (
    row.amountCents +
    row.adjustments.reduce(
      (sum, adjustment) => sum + (adjustment.renegotiationId ? adjustment.amountCents : 0),
      0,
    )
  );
}

/** Across all contracts when the student's coverage was read; otherwise this contract's sales. */
function plannedBookCoverage(
  stageId: string | null,
  {
    coverage,
    materialOrders,
  }: { coverage: MaterialCoverage | undefined; materialOrders: SelectedContract["orders"] },
): { acquired: boolean; awaitingPayment: boolean } {
  if (!stageId) return { acquired: false, awaitingPayment: false };
  if (coverage)
    return {
      acquired: coverage.paid.has(stageId),
      awaitingPayment: coverage.awaitingPayment.has(stageId),
    };
  const sales = materialOrders.filter(
    (order) =>
      order.material?.stageId === stageId ||
      order.material?.items.some((item) => item.stageId === stageId),
  );
  const acquired = sales.some((order) =>
    materialSalePaid(
      order.installments.map((line) => ({
        amountCents: line.amountCents,
        waived: line.waivedAt !== null,
        netPaidCents: line.allocations.reduce(
          (sum, allocation) => sum + remainingAllocationCents(allocation),
          0,
        ),
      })),
    ),
  );
  return { acquired, awaitingPayment: !acquired && sales.length > 0 };
}

export const studentOf = (
  student: SelectedContract["student"],
  now: Date,
): ContractListRow["student"] => ({
  id: student.id,
  fullName: student.fullName,
  placements: academicPlacements(student, now),
});

export function toRow(
  row: SelectedContract,
  { now = new Date(), coverage }: { now?: Date; coverage?: MaterialCoverage | undefined } = {},
): ContractListRow {
  const order = requiredTuitionOrder(row);
  const materialOrders = materialOrdersOf(row.orders);
  const amounts = contractAmounts(order, { materialOrders, now });
  const tuition = tuitionDetails(order, now);
  return {
    id: row.id,
    plannedBooks: row.plannedBooks.map((book) => ({
      semester: book.semester,
      stageId: book.stageId,
      name: book.stage?.name ?? null,
      acquisitionSemester: book.acquisitionSemester,
      ...plannedBookCoverage(book.stageId, { coverage, materialOrders }),
    })),
    payer: row.payer,
    student: studentOf(row.student, now),
    agreedOn: toDateOnlyString(row.agreedOn!),
    signature: contractSignature(row),
    startsOn: toDateOnlyString(row.startsOn!),
    endsOn: toDateOnlyString(row.endsOn!),
    monthlyAmountCents: row.monthlyAmountCents!,
    baseMonthlyAmountCents: row.baseMonthlyAmountCents ?? row.monthlyAmountCents!,
    scholarshipPct: Number(row.scholarshipPct),
    scholarshipAgreement: row.scholarshipAgreement,
    ...amounts,
    ...tuition,
    firstDueDate: toDateOnlyString(order?.firstDueDate ?? row.startsOn!),
    status: linesStatus(
      { orders: row.orders, ended: row.terminatedAt !== null },
      { tuition: tuition.status, now },
    ),
    serviceStatus: contractServiceStatus(row, now),
  };
}

type OwnOrders = { orders: SelectedContract["orders"]; ended: boolean };
const materialOrdersOf = (orders: SelectedContract["orders"]): SelectedContract["orders"] =>
  orders.filter((entry) => entry.kind === "MATERIAL" && !entry.cancelledAt);

/** What a list tells of an enrollment that has charges and no contract. */
export function ordersOutlook(
  own: OwnOrders,
  now: Date,
): Omit<TuitionDetails, "financialSummary"> & Pick<ContractListRow, "materials"> {
  const { financialSummary: _summary, ...tuition } = tuitionDetails(
    contractTuition(own.orders),
    now,
  );
  return {
    ...tuition,
    status: linesStatus(own, { tuition: tuition.status, now }),
    materials: materialOrdersOf(own.orders).map((entry) => materialSummary(entry, now)),
  };
}

/** Late with the fee or a book is late too, as on the student page; keep in step with the SQL. */
function linesStatus(
  { orders, ended }: OwnOrders,
  { tuition, now }: { tuition: ContractListRow["status"]; now: Date },
): ContractListRow["status"] {
  if (ended || tuition === "CANCELADO") return "CANCELADO";
  const late = orders.some(
    (order) => orderFinancialSummary(order, now).financialSummary.overdueCents > 0,
  );
  return late ? "INADIMPLENTE" : tuition;
}

/** Every charge of the contract past its date; the ones already settled are worth nothing today. */
export function pastDueInstallmentIds(row: Pick<SelectedContract, "orders">, now: Date): string[] {
  const today = saoPauloDateOnly(now);
  return row.orders
    .filter((order) => orderFinancialSummary(order, now).financialSummary.overdueCents > 0)
    .flatMap((order) => order.installments)
    .filter((installment) => toDateOnlyString(installment.dueDate) < today)
    .map(({ id }) => id);
}

type TuitionDetails = Pick<
  ContractListRow,
  | "installmentCount"
  | "uniformInstallmentAmountCents"
  | "status"
  | "paymentProgress"
  | "financialSummary"
>;
function tuitionDetails(
  order: SelectedContract["orders"][number] | undefined,
  now: Date,
): TuitionDetails {
  return {
    installmentCount: order?.installmentCount ?? 0,
    uniformInstallmentAmountCents: order ? uniformInstallmentAmount(order) : null,
    ...orderFinancialSummary(order, now),
  };
}

/** What counts on an installment today: neither reversed money nor what only that money had left. */
export function standingEntries({
  adjustments,
  allocations,
}: Pick<
  SelectedContract["orders"][number]["installments"][number],
  "adjustments" | "allocations"
>): { adjustments: { amountCents: number }[]; allocations: { amountCents: number }[] } {
  return {
    adjustments: withoutLeftovers(adjustments, allocations),
    allocations: allocations.map((allocation) => ({
      amountCents: remainingAllocationCents(allocation),
    })),
  };
}

export function orderFinancialSummary(
  order: SelectedContract["orders"][number] | undefined,
  now: Date,
): ReturnType<typeof deriveContractFinancialSummary> {
  return deriveContractFinancialSummary({
    cancelledAt: order?.cancelledAt ?? null,
    installments:
      order?.installments.map((installment) => ({
        ...installment,
        ...standingEntries(installment),
      })) ?? [],
    now,
    installmentCount: order?.installmentCount ?? 0,
  });
}

function contractAmounts(
  order: SelectedContract["orders"][number] | undefined,
  { materialOrders, now }: { materialOrders: SelectedContract["orders"]; now: Date },
): Pick<ContractListRow, "principalAmountCents" | "materialAmountCents" | "materials"> {
  return {
    principalAmountCents:
      (order?.principalAmountCents ?? 0) +
      (order?.installments ?? []).reduce(
        (sum, installment) =>
          sum + renegotiatedInstallmentAmount(installment) - installment.amountCents,
        0,
      ),
    materialAmountCents: materialOrders.reduce((sum, entry) => sum + entry.principalAmountCents, 0),
    materials: materialOrders.map((entry) => materialSummary(entry, now)),
  };
}

function materialSummary(
  entry: SelectedContract["orders"][number],
  now: Date,
): ContractListRow["materials"][number] {
  const material = entry.material;
  return {
    stageIds: materialStageIds(material),
    id: entry.id,
    name: material?.items.map((item) => item.name).join(" + ") || material?.name || "Material",
    paymentLabel: materialPaymentLabel(entry, now),
    totalCents: entry.principalAmountCents,
    count: entry.installmentCount ?? entry.installments.length,
    installmentCents: uniformInstallmentAmount(entry),
  };
}

function materialStageIds(material: SelectedContract["orders"][number]["material"]): string[] {
  if (!material) return [];
  if (material.items.length > 0) return material.items.map((item) => item.stageId);
  return [material.stageId];
}

function materialPaymentLabel(entry: SelectedContract["orders"][number], now: Date): string {
  if (entry.principalAmountCents === 0) return "Sem cobrança";
  const { status } = orderFinancialSummary(entry, now);
  if (status === "QUITADO") return "Pago";
  return status === "SEM_SALDO" ? "Sem saldo" : "Não pago";
}

function contractServiceStatus(row: SelectedContract, now: Date): ContractListRow["serviceStatus"] {
  if (row.terminatedAt) return "ENDED";
  return deriveContractServiceStatus({
    startsOn: toDateOnlyString(row.startsOn!),
    endsOn: toDateOnlyString(row.endsOn!),
    now,
  });
}

function requiredTuitionOrder(
  row: SelectedContract,
): SelectedContract["orders"][number] | undefined {
  const order = contractTuition(row.orders);
  if (!order && isFreeScholarship(row)) return undefined;
  if (!order || !completeTuition(row, order)) throw new Error("Contrato mensal incompleto.");
  return order;
}

/** Tuition posted later on the same contract counts with the agreed plan, which comes first. */
function contractTuition(
  orders: SelectedContract["orders"],
): SelectedContract["orders"][number] | undefined {
  const tuition = orders.filter((entry) => entry.kind === "TUITION");
  const active = tuition.filter((entry) => !entry.cancelledAt);
  const [main, ...others] = active.length > 0 ? active : tuition;
  if (!main || others.length === 0) return main;
  const all = [main, ...others];
  return {
    ...main,
    principalAmountCents: all.reduce((sum, entry) => sum + entry.principalAmountCents, 0),
    installmentCount: all.reduce(
      (sum, entry) => sum + (entry.installmentCount ?? entry.installments.length),
      0,
    ),
    installments: all.flatMap((entry) => entry.installments),
  };
}

const FULL_SCHOLARSHIP_PCT = 100;
function isFreeScholarship(row: SelectedContract): boolean {
  return Boolean(
    Number(row.scholarshipPct) === FULL_SCHOLARSHIP_PCT &&
    row.monthlyAmountCents === 0 &&
    row.agreedOn &&
    row.startsOn &&
    row.endsOn,
  );
}

function completeTuition(
  row: SelectedContract,
  order: SelectedContract["orders"][number],
): boolean {
  return Boolean(
    row.agreedOn &&
    row.startsOn &&
    row.endsOn &&
    row.monthlyAmountCents !== null &&
    order.firstDueDate &&
    order.installmentCount !== null,
  );
}
