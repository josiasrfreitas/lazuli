import { cashMovements } from "./cash-movements.js";
import { sql } from "kysely";
import { forecastQuery } from "./installments-query.js";
import { homePeriod } from "../../dashboard/home-insights.js";

import type { FinanceDatabase } from "./shared.js";

type CashDay = { day: string; received: number | null; paid: number | null };
export async function dailyCash(
  db: FinanceDatabase,
  { from, through }: { from: string; through: string },
): Promise<CashDay[]> {
  return db.$queryRaw<CashDay[]>`
    WITH movements(day,received,paid) AS (
      SELECT day,cents,null::int FROM (${cashMovements}) cash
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
}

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
  const charges = await forecastQuery({
    kysely: db.$kysely,
    businessDate: through,
    search: undefined,
  })
    .selectFrom("forecast")
    .select(["dueDate", sql<number>`sum("forecastCents")::float8`.as("expectedCents")])
    .where("dueDate", ">=", from)
    .where(
      "dueDate",
      "<",
      sql<string>`(date_trunc('month',${through}::date)+interval '1 month')::date::text`,
    )
    .groupBy("dueDate")
    .execute();
  const cash = await dailyCash(db, { from, through });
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
