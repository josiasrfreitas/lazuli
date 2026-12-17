import { contractSignature, signatureSelect } from "./signature.js";
import type { TransactionClient } from "@lazuli/db";
import { ledgerQuery } from "./installments-query.js";
type Item = { status: string; dueDate: string };
function payment(rows: Item[]) {
  if (!rows.length)
    return { state: "unknown", date: null, reason: "Pagamento sem informação" } as const;
  const pending = rows.filter((r) => r.status !== "PAID" && r.status !== "WAIVED");
  if (!pending.length)
    return {
      state: rows.some((r) => r.status === "WAIVED") ? "waived" : "paid",
      date: null,
      reason: null,
    } as const;
  return {
    state: pending.some((r) => r.status === "OVERDUE") ? "overdue" : "dated",
    date: pending.map((r) => r.dueDate).sort()[0]!,
    reason: null,
  } as const;
}
export async function renewalFinance(
  db: TransactionClient,
  ids: string[],
  today: string,
  start: Date,
) {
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
  const chosen = new Map<string, (typeof contracts)[number]>();
  for (const row of contracts) {
    if (row.startsOn && row.startsOn > start) continue;
    if (!chosen.has(row.studentId)) chosen.set(row.studentId, row);
  }
  const orderIds = [...chosen.values()].flatMap((r) => r.orders.map((o) => o.id));
  const installments = orderIds.length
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
      const all = row.orders.flatMap((o) => byOrder.get(o.id) ?? []);
      const tuition = all.filter((i) => i.origin === "TUITION");
      const material = payment(all.filter((i) => i.origin === "MATERIAL"));
      return [
        studentId,
        {
          contractEnd: row.endsOn?.toISOString().slice(0, 10) ?? null,
          durationMonths: row.durationMonths,
          agreedOn: row.agreedOn?.toISOString().slice(0, 10) ?? null,
          lateInstallment: tuition.length ? tuition.some((i) => i.status === "OVERDUE") : null,
          enrollment: payment(all.filter((i) => i.origin === "ENROLLMENT_FEE")),
          material,
          contractId: row.id,
          signature: contractSignature(row),
        },
      ] as const;
    }),
  );
}
