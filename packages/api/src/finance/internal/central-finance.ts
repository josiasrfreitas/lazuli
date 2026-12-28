import { contractSignature, signatureSelect, signedPlans } from "./signature.js";
import type { TransactionClient } from "@lazuli/db";
import { ledgerQuery } from "./installments-query.js";
type Item = { status: string; dueDate: string };
const DATE_LENGTH = 10;
const NOT_SIGNED = { signedOn: null, signatureVersion: 0, signatureRecordedBy: null };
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
  /** The contract the signature is of: the one of the semester's enrollment, or none yet. */
  readonly contractId: string | null;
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
/**
 * The contract that counts for each student, from a list that brings the longest first. A semester
 * under way also counts the ones signed since it began; one still to start only fills the gap.
 */
function chooseContracts<Contract extends { studentId: string; startsOn: Date | null }>(
  contracts: Contract[],
  { today, start }: { today: string; start: Date },
): Map<string, Contract> {
  const reference = new Date(Math.max(start.getTime(), new Date(today).getTime()));
  const upcoming = (row: Contract): boolean => row.startsOn !== null && row.startsOn > reference;
  const chosen = new Map<string, Contract>();
  for (const row of [
    ...contracts.filter((item) => !upcoming(item)),
    ...contracts.filter((item) => upcoming(item)),
  ])
    if (!chosen.has(row.studentId)) chosen.set(row.studentId, row);
  return chosen;
}

type Period = { studentId: string; startsOn: Date | null; endsOn: Date | null };
/** The last enrollment to start among the ones that reach the semester, as the person's panel reads. */
function reachingLast<Row extends Period>(
  rows: Row[],
  { from, end }: { from: Date; end: Date },
): Map<string, Row> {
  const last = new Map<string, Row>();
  for (const row of rows) {
    const { studentId, startsOn, endsOn } = row;
    if (!startsOn || !endsOn || startsOn > end || endsOn < from) continue;
    const known = last.get(studentId);
    if (!known || known.startsOn! < startsOn) last.set(studentId, row);
  }
  return last;
}

const dayOf = (date: Date | null): string | null =>
  date?.toISOString().slice(0, DATE_LENGTH) ?? null;
type Agreed = { endsOn: Date | null; durationMonths: number | null; agreedOn: Date | null };
type Signed = { id: string } & Parameters<typeof contractSignature>[0];
type Origin = "TUITION" | "MATERIAL" | "ENROLLMENT_FEE";
function financeOf(
  row: Agreed,
  input: {
    signed: Signed | null;
    changed: Awaited<ReturnType<typeof signedPlans>>;
    installments: (Item & { origin: string })[];
  },
): RenewalFinance {
  const { signed, changed, installments } = input;
  const of = (origin: Origin): Item[] => installments.filter((item) => item.origin === origin);
  const tuition = of("TUITION");
  return {
    contractEnd: dayOf(row.endsOn),
    durationMonths: row.durationMonths,
    agreedOn: dayOf(row.agreedOn),
    lateInstallment: tuition.length > 0 ? tuition.some(({ status }) => status === "OVERDUE") : null,
    enrollment: payment(of("ENROLLMENT_FEE")),
    material: payment(of("MATERIAL")),
    contractId: signed?.id ?? null,
    signature: contractSignature(signed ?? NOT_SIGNED, changed.get(signed?.id ?? "")),
  };
}

type Reader = { ids: string[]; today: string; start: Date; end: Date };
export async function renewalFinance(
  db: TransactionClient,
  { ids, today, start, end }: Reader,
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
  const chosen = chooseContracts(contracts, { today, start });
  const unsigned = await db.registration.findMany({
    where: { studentId: { in: ids }, deletedAt: null, endedOn: null, contract: null },
    select: { studentId: true, startsOn: true, endsOn: true },
  });
  const from = new Date(Math.max(start.getTime(), new Date(today).getTime()));
  const enrolled = reachingLast(
    [
      ...contracts.map((contract) => ({ ...contract, contract })),
      ...unsigned.map((row) => ({ ...row, contract: null })),
    ],
    { from, end },
  );
  const signing = new Map(
    [...chosen].map(([studentId, row]) => {
      const enrollment = enrolled.get(studentId);
      return [studentId, enrollment ? enrollment.contract : row] as const;
    }),
  );
  const changed = await signedPlans(
    db,
    [...signing.values()].flatMap((row) => (row ? [row.id] : [])),
  );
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
      const signed = signing.get(studentId) ?? null;
      const all = row.orders.flatMap((order) => byOrder.get(order.id) ?? []);
      return [studentId, financeOf(row, { signed, changed, installments: all })] as const;
    }),
  );
}
