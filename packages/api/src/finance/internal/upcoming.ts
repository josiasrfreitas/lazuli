import { sql } from "kysely";
import { saoPauloDateOnly } from "@lazuli/domain";
import { forecastQuery, forecastBalance } from "./installments-query.js";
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
  const incoming = await forecastQuery({
    kysely: db.$kysely,
    businessDate: today,
    search: undefined,
  })
    .selectFrom("forecast")
    .where("dueDate", ">", today)
    .where("dueDate", "<=", month)
    .select([
      sql<number>`coalesce(sum(${forecastBalance}) filter(where "dueDate"<=${week}),0)::float8`.as(
        "week",
      ),
      sql<number>`coalesce(sum(${forecastBalance}),0)::float8`.as("month"),
    ])
    .executeTakeFirstOrThrow();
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
    days7: { receivableCents: incoming.week, payableCents: outgoing.week },
    days30: { receivableCents: incoming.month, payableCents: outgoing.month },
  };
}
