import { contractSignature, signatureSelect } from "./signature.js";
import type { TransactionClient } from "@lazuli/db";
import { ledgerQuery } from "./installments-query.js";
type Item = { status: string; dueDate: string };
const DATE_LENGTH = 10;
type Payment = {
  readonly state: "unknown" | "waived" | "paid" | "overdue" | "dated";
  readonly date: string | null;
  readonly reason: string | null;
};
export type RenewalFinance = {
  readonly contractEnd: string | null;
  readonly durationMonths: number | null;
  readonly agreedOn: string | null;
  readonly lateInstallment: boolean | null;
  readonly enrollment: Payment;
  readonly material: Payment;
  readonly contractId: string;
  readonly signature: ReturnType<typeof contractSignature>;
};
function payment(rows: Item[]): Payment {
  if (rows.length === 0)
    return { state: "unknown", date: null, reason: "Pagamento sem informação" } as const;
  const pending = rows.filter((item) => item.status !== "PAID" && item.status !== "WAIVED");
  if (pending.length === 0)
    return {
      state: rows.some((item) => item.status === "WAIVED") ? "waived" : "paid",
      date: null,
      reason: null,
    } as const;
  return {
    state: pending.some((item) => item.status === "OVERDUE") ? "overdue" : "dated",
    date: pending.map((item) => item.dueDate).toSorted()[0]!,
    reason: null,
  } as const;
}
export async function renewalFinance(
  db: TransactionClient,
  { ids, today, start }: { ids: string[]; today: string; start: Date },
): Promise<Map<string, RenewalFinance>> {
  const contracts = await db.contract.findMany({
    where: { studentId: { in: ids }, deletedAt: null, terminatedAt: null },
    select: {
      studentId: true,
      id: true,
      startsOn: true,
      endsOn: true,
      durationMonths: true,
      agreedOn: true,
      ...signatureSelect,
      orders: { where: { deletedAt: null, cancelledAt: null }, select: { id: true } },
    },
    orderBy: [{ endsOn: { sort: "desc", nulls: "last" } }, { id: "asc" }],
  });
  // A semester under way also counts the contracts signed since it began.
  const reference = new Date(Math.max(start.getTime(), new Date(today).getTime()));
  const chosen = new Map<string, (typeof contracts)[number]>();
  const upcoming = new Map<string, (typeof contracts)[number]>();
  for (const row of contracts) {
    if (row.startsOn && row.startsOn > reference) {
      if (!upcoming.has(row.studentId)) upcoming.set(row.studentId, row);
    } else if (!chosen.has(row.studentId)) chosen.set(row.studentId, row);
  }
  for (const [studentId, row] of upcoming) if (!chosen.has(studentId)) chosen.set(studentId, row);
  const orderIds = [...chosen.values()].flatMap((item) => item.orders.map((order) => order.id));
  const installments =
    orderIds.length > 0
      ? await ledgerQuery({
          kysely: db.$kysely,
          businessDate: today,
          search: undefined,
          allocationThrough: today,
        })
          .selectFrom("ledger")
          .select(["orderId", "status", "origin", "dueDate"])
          .where("orderId", "in", orderIds)
          .execute()
      : [];
  const byOrder = new Map<string, typeof installments>();
  for (const item of installments) {
    const list = byOrder.get(item.orderId) ?? [];
    list.push(item);
    byOrder.set(item.orderId, list);
  }
  return new Map(
    [...chosen].map(([studentId, row]) => {
      const all = row.orders.flatMap((order) => byOrder.get(order.id) ?? []);
      const tuition = all.filter((installment) => installment.origin === "TUITION");
      const material = payment(all.filter((installment) => installment.origin === "MATERIAL"));
      return [
        studentId,
        {
          contractEnd: row.endsOn?.toISOString().slice(0, DATE_LENGTH) ?? null,
          durationMonths: row.durationMonths,
          agreedOn: row.agreedOn?.toISOString().slice(0, DATE_LENGTH) ?? null,
          lateInstallment:
            tuition.length > 0
              ? tuition.some((installment) => installment.status === "OVERDUE")
              : null,
          enrollment: payment(all.filter((installment) => installment.origin === "ENROLLMENT_FEE")),
          material,
          contractId: row.id,
          signature: contractSignature(row),
        },
      ] as const;
    }),
  );
}
