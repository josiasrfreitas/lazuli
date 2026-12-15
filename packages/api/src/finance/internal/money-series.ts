import { sql } from "kysely";
import { homePeriod } from "../../dashboard/home-insights.js";
import { ledgerQuery } from "./installments-query.js";
import type { FinanceDatabase } from "./shared.js";

type Month = {
  month: string;
  expectedCents: number;
  maturedCents: number;
  receivedCents: number;
  paidCents: number;
  hasExpenses: boolean;
  hasRevenue: boolean;
};
type Series = {
  through: string;
  previousThrough: string;
  closed: Month[];
  current: Month;
  previous: Month;
};

/** Full forecast by due date. Cash and matured amounts stop on the civil cutoff. */
export async function moneySeries(
  db: FinanceDatabase,
  { now, months }: { now: Date; months: number },
): Promise<Series> {
  const {
    months: keys,
    through,
    previousThrough,
    previousMonth,
  } = homePeriod(now, { seriesMonths: months });
  const from = keys[0] + "-01";
  const ledger = ledgerQuery({ kysely: db.$kysely, businessDate: through, search: undefined });
  const charges = await ledger
    .selectFrom("ledger")
    .select(["dueDate", sql<number>`sum("expectedAmountCents")::float8`.as("expectedCents")])
    .where("status", "!=", "WAIVED")
    .where("dueDate", ">=", from)
    .where(
      "dueDate",
      "<=",
      sql<string>`to_char(date_trunc('month',${through}::date)+interval '1 month - 1 day','YYYY-MM-DD')`,
    )
    .groupBy("dueDate")
    .execute();
  const cash = await db.$queryRaw<{ day: string; received: number | null; paid: number | null }[]>`
    WITH movements(day,received,paid) AS (
      SELECT date,amount_cents,null::int FROM "PaymentEntry" WHERE deleted_at IS NULL
      UNION ALL
      SELECT CASE WHEN r.kind='CANCELLATION' THEN p.date ELSE r.occurred_on END,-r.amount_cents,null
      FROM payment_reversals r JOIN "PaymentEntry" p ON p.id=r.payment_entry_id
      WHERE r.deleted_at IS NULL AND p.deleted_at IS NULL
      UNION ALL
      SELECT p."paidOn",null,a."amountCents" FROM "SupplierPayment" p
      JOIN "SupplierPaymentAllocation" a ON a."paymentId"=p.id
      JOIN "PayableInstallment" i ON i.id=a."installmentId"
      JOIN "Expense" e ON e.id=i."expenseId"
      WHERE p.deleted_at IS NULL AND a.deleted_at IS NULL AND i.deleted_at IS NULL AND e.deleted_at IS NULL
        AND NOT EXISTS(SELECT FROM "SupplierPaymentReversal" r WHERE r."paymentId"=p.id AND r.deleted_at IS NULL)
    )
    SELECT day::text AS day,sum(received)::float8 received,sum(paid)::float8 paid FROM movements
    WHERE day BETWEEN ${from}::date AND ${through}::date GROUP BY day`;
  const expenses = await db.$queryRaw<{ month: string }[]>`
    SELECT DISTINCT to_char(i."dueDate",'YYYY-MM') AS month FROM "PayableInstallment" i
    JOIN "Expense" e ON e.id=i."expenseId" WHERE i.deleted_at IS NULL AND e.deleted_at IS NULL
    AND i."dueDate">=${from}::date AND i."dueDate"<date_trunc('month',${through}::date)+interval '1 month'`;
  function summarize(month: string, cut: string): Month {
    const row = {
      month,
      expectedCents: 0,
      maturedCents: 0,
      receivedCents: 0,
      paidCents: 0,
      hasExpenses: expenses.some((item) => item.month === month),
      hasRevenue: false,
    };
    for (const charge of charges) {
      if (!charge.dueDate.startsWith(month)) continue;
      row.hasRevenue = true;
      row.expectedCents += charge.expectedCents;
      if (charge.dueDate <= cut) row.maturedCents += charge.expectedCents;
    }
    for (const item of cash) {
      if (!item.day.startsWith(month) || item.day > cut) continue;
      row.hasRevenue ||= item.received !== null;
      row.hasExpenses ||= item.paid !== null;
      row.receivedCents += Number(item.received);
      row.paidCents += Number(item.paid);
    }
    return row;
  }
  return {
    through,
    previousThrough,
    closed: keys.slice(0, -1).map((key) => summarize(key, through)),
    current: summarize(keys.at(-1)!, through),
    previous: summarize(previousMonth, previousThrough),
  };
}
