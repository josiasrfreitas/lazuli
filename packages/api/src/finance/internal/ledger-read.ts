import {
  saoPauloDateOnly,
  deriveInstallmentLedgers,
  saoPauloMonthDateOnlyUtcBounds,
  toWhatsAppUrl,
  type InstallmentLedger,
  type ReceivablesSnapshot,
} from "@lazuli/domain";

import { sql } from "kysely";
import { withoutLeftovers } from "./canceled-leftovers.js";
import { forecastQuery, forecastBalance } from "./installments-query.js";
import { remainingAllocationCents } from "./payment-net.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

type LoadedReceivablesInstallment = {
  id: string;
  orderId: string;
  amountCents: number;
  dueDate: Date;
  waivedAt: Date | null;
  order: {
    kind: string;
    cancelledAt: Date | null;
    payer: { id: string; name: string } | null;
    contract: {
      payer: { id: string; name: string };
      student: { id: string; fullName: string; phone: string | null };
    } | null;
    beneficiaries: Array<{
      student: { id: string; fullName: string; phone: string | null };
    }>;
  };
  adjustments: Array<{ amountCents: number }>;
  allocations: Array<{ amountCents: number }>;
};

type MonetaryEntry = { installmentId: string; amountCents: number };

export type DerivedReceivablesInstallment = {
  id: string;
  orderId: string;
  dueDate: string;
  isCollectible: boolean;
  ledger: InstallmentLedger;
  payer: { id: string; name: string };
  beneficiaries: Array<{ studentId: string; fullName: string; whatsAppUrl: string | null }>;
};

export type OverdueListRow = {
  installmentId: string;
  orderId: string;
  payer: { id: string; name: string };
  beneficiaries: Array<{ studentId: string; fullName: string; whatsAppUrl: string | null }>;
  dueDate: string;
  ledger: InstallmentLedger;
};

export type OverdueListResult = {
  rows: OverdueListRow[];
};

export async function receivablesSnapshot(
  database: FinanceDatabase,
  now: Date,
): Promise<ReceivablesSnapshot> {
  const today = saoPauloDateOnly(now);
  const { expectedThisMonthCents, ...ageBuckets } = await forecastQuery({
    kysely: database.$kysely,
    businessDate: today,
    search: undefined,
  })
    .selectFrom("forecast")
    .select([
      sql<number>`coalesce(sum("forecastCents") filter(where left("dueDate",7)=left(${today},7)),0)::float8`.as(
        "expectedThisMonthCents",
      ),
      sql<number>`coalesce(sum(${forecastBalance}) filter(where "overdueDays" between 1 and 7),0)::float8`.as(
        "days1To7Cents",
      ),
      sql<number>`coalesce(sum(${forecastBalance}) filter(where "overdueDays" between 8 and 29),0)::float8`.as(
        "days8To30Cents",
      ),
      sql<number>`coalesce(sum(${forecastBalance}) filter(where "overdueDays" >=30),0)::float8`.as(
        "days30PlusCents",
      ),
    ])
    .executeTakeFirstOrThrow();
  return {
    expectedThisMonthCents,
    ageBuckets,
    overdueCents: ageBuckets.days1To7Cents + ageBuckets.days8To30Cents + ageBuckets.days30PlusCents,
    receivedThisMonthCents: await loadReceivedThisMonthCents(database, now),
  };
}

export async function overdueList(
  database: FinanceDatabase,
  now: Date,
): Promise<OverdueListResult> {
  const derivedInstallments = await loadDerivedReceivablesInstallments(database, now);

  const overdueInstallments = derivedInstallments.filter(
    (installment) =>
      installment.isCollectible &&
      installment.ledger.status === "OVERDUE" &&
      installment.ledger.collectibleRemainingCents > 0,
  );

  const rows = sortInstallmentsByDueDate(overdueInstallments).map((installment) => ({
    installmentId: installment.id,
    orderId: installment.orderId,
    payer: installment.payer,
    beneficiaries: installment.beneficiaries,
    dueDate: installment.dueDate,
    ledger: installment.ledger,
  }));

  return { rows };
}

async function loadDerivedReceivablesInstallments(
  database: FinanceDatabase,
  now: Date,
): Promise<DerivedReceivablesInstallment[]> {
  const installments = await loadActiveOrderInstallments(database);

  const ledgers = deriveInstallmentLedgers({
    installments: installments.map((installment) => ({
      ...installment,
      orderCancelledAt: installment.order.cancelledAt,
    })),
    now,
  });
  return installments.map((installment, index) => {
    const isCollectible = installment.order.cancelledAt === null && installment.waivedAt === null;
    const ledger = ledgers[index]!;

    return {
      id: installment.id,
      orderId: installment.orderId,
      dueDate: toDateOnlyString(installment.dueDate),
      isCollectible,
      ledger,
      payer: installment.order.contract?.payer ?? installment.order.payer!,
      beneficiaries:
        installment.order.contract === null
          ? installment.order.beneficiaries.map((beneficiary) => ({
              studentId: beneficiary.student.id,
              fullName: beneficiary.student.fullName,
              whatsAppUrl: toWhatsAppUrl(beneficiary.student.phone),
            }))
          : [
              {
                studentId: installment.order.contract.student.id,
                fullName: installment.order.contract.student.fullName,
                whatsAppUrl: toWhatsAppUrl(installment.order.contract.student.phone),
              },
            ],
    };
  });
}

async function loadReceivedThisMonthCents(database: FinanceDatabase, now: Date): Promise<number> {
  const { startDateOnlyUtc, endExclusiveDateOnlyUtc } = saoPauloMonthDateOnlyUtcBounds(now);
  const allocations = await database.paymentAllocation.findMany({
    where: {
      deletedAt: null,
      paymentEntry: {
        deletedAt: null,
        date: {
          gte: startDateOnlyUtc,
          lt: endExclusiveDateOnlyUtc,
        },
      },
    },
    select: {
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null, kind: "CANCELLATION" } },
        select: { amountCents: true },
      },
    },
  });
  const refunds = await database.paymentReversalAllocation.findMany({
    where: {
      deletedAt: null,
      reversal: {
        deletedAt: null,
        kind: "REFUND",
        occurredOn: { gte: startDateOnlyUtc, lt: endExclusiveDateOnlyUtc },
      },
    },
    select: { amountCents: true },
  });
  return (
    allocations.reduce(
      (total, allocation) =>
        total +
        allocation.amountCents -
        allocation.reversals.reduce((sum, reversal) => sum + reversal.amountCents, 0),
      0,
    ) - refunds.reduce((total, refund) => total + refund.amountCents, 0)
  );
}

async function loadActiveOrderInstallments(
  database: FinanceDatabase,
): Promise<LoadedReceivablesInstallment[]> {
  const installments = await database.installment.findMany({
    where: { order: { cancelledAt: null } },
    select: {
      id: true,
      orderId: true,
      amountCents: true,
      dueDate: true,
      waivedAt: true,
      order: {
        select: {
          kind: true,
          cancelledAt: true,
          payer: { select: { id: true, name: true } },
          contract: {
            select: {
              payer: { select: { id: true, name: true } },
              student: { select: { id: true, fullName: true, phone: true } },
            },
          },
          beneficiaries: {
            select: {
              student: { select: { id: true, fullName: true, phone: true } },
            },
          },
        },
      },
    },
  });
  return loadInstallmentEntries(database, installments);
}

async function loadInstallmentEntries<Row extends { id: string }>(
  database: FinanceDatabase,
  installments: Row[],
): Promise<Array<Row & { adjustments: MonetaryEntry[]; allocations: MonetaryEntry[] }>> {
  const installmentIds = installments.map((installment) => installment.id);
  const adjustments = await database.installmentAdjustment.findMany({
    where: { installmentId: { in: installmentIds }, deletedAt: null },
    select: {
      installmentId: true,
      amountCents: true,
      role: true,
      reason: true,
      paymentAllocationId: true,
    },
  });
  const allocations = await database.paymentAllocation.findMany({
    where: {
      installmentId: { in: installmentIds },
      deletedAt: null,
      paymentEntry: { deletedAt: null },
    },
    select: {
      id: true,
      installmentId: true,
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true, reversal: { select: { kind: true } } },
      },
    },
  });
  const adjustmentsByInstallment = groupByInstallment(adjustments);
  const allocationsByInstallment = groupByInstallment(allocations);

  return installments.map((installment) => ({
    ...installment,
    adjustments: withoutLeftovers(
      adjustmentsByInstallment.get(installment.id) ?? [],
      allocationsByInstallment.get(installment.id) ?? [],
    ),
    allocations: (allocationsByInstallment.get(installment.id) ?? []).map((allocation) => ({
      installmentId: installment.id,
      amountCents: remainingAllocationCents(allocation),
    })),
  }));
}

function groupByInstallment<Row extends { installmentId: string }>(
  rows: Row[],
): Map<string, Row[]> {
  const byInstallment = new Map<string, Row[]>();
  for (const row of rows) {
    const group = byInstallment.get(row.installmentId) ?? [];
    group.push(row);
    byInstallment.set(row.installmentId, group);
  }
  return byInstallment;
}

function sortInstallmentsByDueDate(
  installments: DerivedReceivablesInstallment[],
): DerivedReceivablesInstallment[] {
  let sortedInstallments: DerivedReceivablesInstallment[] = [];

  for (const installment of installments) {
    const insertionIndex = sortedInstallments.findIndex(
      (sortedInstallment) => sortedInstallment.dueDate > installment.dueDate,
    );

    if (insertionIndex === -1) {
      sortedInstallments = [...sortedInstallments, installment];
      continue;
    }

    sortedInstallments = [
      ...sortedInstallments.slice(0, insertionIndex),
      installment,
      ...sortedInstallments.slice(insertionIndex),
    ];
  }

  return sortedInstallments;
}
