import type {
  FinanceOverduePayerGroup,
  FinancePayerGroup,
  FinanceInstallmentRow,
} from "@lazuli/validators";
import { chargeDescription } from "./internal/charge-source.js";

type InstallmentGroupRow = Omit<FinanceInstallmentRow, "payer" | "beneficiaries" | "material"> & {
  material?: FinanceInstallmentRow["material"] | null;
  payerId: string;
  payerName: string;
  dueDateSort: string;
};

export type OverdueGroupRow = InstallmentGroupRow & {
  installmentCount: number;
  groupBalanceCents: number;
  maxOverdueDays: number;
};
export type GroupedGroupRow = InstallmentGroupRow & {
  installmentCount: number;
  groupBalanceCents: number;
  groupPaidCents: number;
  maxOverdueDays: number;
};

export type LoadedBeneficiaries = {
  byOrder: Map<string, FinanceInstallmentRow["beneficiaries"]>;
  ordered: FinanceInstallmentRow["beneficiaries"];
};

export function toPublicRow(
  row: InstallmentGroupRow,
  beneficiaries: LoadedBeneficiaries,
): FinanceInstallmentRow {
  return {
    installmentId: row.installmentId,
    orderId: row.orderId,
    origin: row.origin,
    ...(row.material ? { material: row.material } : {}),
    sequenceNumber: row.sequenceNumber,
    scheduleTotal: row.scheduleTotal,
    payer: { id: row.payerId, name: row.payerName },
    beneficiaries: beneficiaries.byOrder.get(row.orderId) ?? [],
    dueDate: row.dueDate,
    paidOn: row.paidOn,
    suspendedUntil: row.suspendedUntil,
    originalAmountCents: row.originalAmountCents,
    expectedAmountCents: row.expectedAmountCents,
    paidAmountCents: row.paidAmountCents,
    collectibleBalanceCents: row.collectibleBalanceCents,
    onTimeAmountCents: row.onTimeAmountCents,
    description: chargeDescription({ kind: row.origin, description: row.description ?? null }),
    chargeSource: row.chargeSource,
    status: row.status,
    ...(row.terminationRole ? { terminationRole: row.terminationRole } : {}),
    overdueDays: row.overdueDays,
    ...(row.suspendedUntil ? { suspendedUntil: row.suspendedUntil } : {}),
  };
}

type OverdueGroupRows = Omit<FinanceOverduePayerGroup, "beneficiaries">;
type OverduePublicRow = FinanceOverduePayerGroup["rows"][number];

export function groupOverdueRows(
  rows: OverdueGroupRow[],
  beneficiaries: LoadedBeneficiaries,
): FinanceOverduePayerGroup[] {
  const groups = new Map<string, OverdueGroupRows>();
  for (const row of rows) {
    let group = groups.get(row.payerId);
    if (!group) {
      group = {
        payer: { id: row.payerId, name: row.payerName },
        installmentCount: row.installmentCount,
        collectibleBalanceCents: row.groupBalanceCents,
        maxOverdueDays: row.maxOverdueDays,
        rows: [],
      };
      groups.set(row.payerId, group);
    }
    // The overdue CTE filters these rows by status; keep the runtime value so the output schema
    // still rejects a query regression instead of coercing it to OVERDUE here.
    group.rows.push(toPublicRow(row, beneficiaries) as OverduePublicRow);
  }
  return [...groups.values()].map((group) => {
    const studentIds = new Set(
      group.rows.flatMap((row) => row.beneficiaries.map((student) => student.studentId)),
    );
    return {
      ...group,
      beneficiaries: [
        ...new Map(
          beneficiaries.ordered
            .filter((student) => studentIds.has(student.studentId))
            .map((student) => [student.studentId, student]),
        ).values(),
      ],
    };
  });
}

export function groupPayerRows(
  rows: GroupedGroupRow[],
  beneficiaries: LoadedBeneficiaries,
): FinancePayerGroup[] {
  const groups = new Map<string, FinancePayerGroup>();
  for (const row of rows) {
    let group = groups.get(row.payerId);
    if (!group) {
      group = {
        payer: { id: row.payerId, name: row.payerName },
        installmentCount: row.installmentCount,
        collectibleBalanceCents: row.groupBalanceCents,
        paidAmountCents: row.groupPaidCents,
        maxOverdueDays: row.maxOverdueDays,
        beneficiaries: [],
        rows: [],
      };
      groups.set(row.payerId, group);
    }
    group.rows.push(toPublicRow(row, beneficiaries));
  }
  return [...groups.values()].map((group) => ({
    ...group,
    beneficiaries: [
      ...new Map(
        group.rows
          .flatMap((row) => row.beneficiaries)
          .map((student) => [student.studentId, student] as const),
      ).values(),
    ],
  }));
}
