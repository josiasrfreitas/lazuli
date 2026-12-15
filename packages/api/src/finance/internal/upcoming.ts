import { sql } from "kysely";
import { saoPauloDateOnly } from "@lazuli/domain";
import { scheduledReceivables } from "./money-series.js";
import { payableBalances } from "./payable-balances.js";
import type { FinanceDatabase } from "./shared.js";

type Window = { receivableCents: number; payableCents: number };
/** As in payablesPosition, tomorrow is day one and the longer window includes the shorter. */
export async function upcoming(
  db: FinanceDatabase,
  now: Date,
): Promise<{ today: string; days7: Window; days30: Window }> {
  const today = saoPauloDateOnly(now);
  const week = sql<string>`(${today}::date+7)::text`;
  const month = sql<string>`(${today}::date+30)::text`;
  // First restrict to upcoming installments. Only their allocations can reduce this balance.
  const [incoming] = await db.$queryRaw<{ week: number; month: number }[]>`
    WITH balances AS (
      SELECT i.due_date,greatest(0,i.expected-coalesce(paid.amount,0)) AS balance
      FROM (${scheduledReceivables}) i
      LEFT JOIN LATERAL (
        SELECT sum(a.amount_cents-coalesce((
          SELECT sum(line.amount_cents) FROM payment_reversal_allocations line
          JOIN payment_reversals r ON r.id=line.payment_reversal_id AND r.deleted_at IS NULL
          WHERE line.payment_allocation_id=a.id AND line.deleted_at IS NULL
        ),0)) amount
        FROM "PaymentAllocation" a JOIN "PaymentEntry" p ON p.id=a.payment_entry_id
        WHERE a.installment_id=i.id AND a.deleted_at IS NULL AND p.deleted_at IS NULL
      ) paid ON true
      WHERE i.due_date BETWEEN ${today}::date+1 AND ${today}::date+30
    )
    SELECT coalesce(sum(balance) FILTER(WHERE due_date<=${today}::date+7),0)::float8 AS week,
      coalesce(sum(balance),0)::float8 AS month FROM balances`;
  const outgoing = await payableBalances(db)
    .where("dueDate", ">", today)
    .where("dueDate", "<=", month)
    .where("openCents", ">", 0)
    .select([
      sql<number>`coalesce(sum("openCents") filter(where "dueDate"<=${week}),0)::float8`.as("week"),
      sql<number>`coalesce(sum("openCents"),0)::float8`.as("month"),
    ])
    .executeTakeFirstOrThrow();
  return {
    today,
    days7: { receivableCents: incoming!.week, payableCents: outgoing.week },
    days30: { receivableCents: incoming!.month, payableCents: outgoing.month },
  };
}
