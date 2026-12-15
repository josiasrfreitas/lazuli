import { sql, type AliasedRawBuilder } from "kysely";
import { saoPauloDateOnly } from "@lazuli/domain";
import { ledgerQuery } from "./installments-query.js";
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
  const sums = (
    amount: "openCents" | "collectibleBalanceCents",
  ): [AliasedRawBuilder<number, "week">, AliasedRawBuilder<number, "month">] => [
    sql<number>`coalesce(sum(${sql.ref(amount)}) filter(where "dueDate"<=${week}),0)::float8`.as(
      "week",
    ),
    sql<number>`coalesce(sum(${sql.ref(amount)}),0)::float8`.as("month"),
  ];
  const incoming = await ledgerQuery({ kysely: db.$kysely, businessDate: today, search: undefined })
    .selectFrom("ledger")
    .where("dueDate", ">", today)
    .where("dueDate", "<=", month)
    .where("status", "!=", "WAIVED")
    .where("collectibleBalanceCents", ">", 0)
    .select(sums("collectibleBalanceCents"))
    .executeTakeFirstOrThrow();
  const outgoing = await payableBalances(db)
    .where("dueDate", ">", today)
    .where("dueDate", "<=", month)
    .where("openCents", ">", 0)
    .select(sums("openCents"))
    .executeTakeFirstOrThrow();
  return {
    today,
    days7: { receivableCents: incoming.week, payableCents: outgoing.week },
    days30: { receivableCents: incoming.month, payableCents: outgoing.month },
  };
}
