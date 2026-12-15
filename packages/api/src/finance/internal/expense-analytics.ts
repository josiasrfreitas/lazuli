import type { KyselyDatabase } from "@lazuli/db";
import { sql, type SelectQueryBuilder } from "kysely";
import { saoPauloDateOnly } from "@lazuli/domain";
import { dailyCash } from "./money-series.js";
import { payableBalances } from "./payable-balances.js";
import type { FinanceDatabase } from "./shared.js";

type Period = { from: string; to: string };
type Year = { year: number; now: Date };
type Paid = { month: string; paidCents: number };
type Category = { category: string; dueCents: number };
type Band = { band: string; openCents: number };
export type ExpenseAnalytics = {
  expenseMonths(input: Year): Promise<(Paid & { dueCents: number })[]>;
  expenseRevenue(input: Year): Promise<(Paid & { receivedCents: number })[]>;
  expenseCategories(period: Period): Promise<(Category & { share: number })[]>;
  largestExpenses(period: Period): Promise<(Category & { supplier: string })[]>;
  payablesPosition(now: Date): Promise<Band[]>;
};
const MONTHS = 12;

/** Civil dates in America/Sao_Paulo. Each active installment contributes its face value
 * in cents once on dueDate, including materialized recurring occurrences. Never add the
 * parent amount or project missing occurrences. Competence and creation time do not move it.
 */
function scheduled(
  db: FinanceDatabase,
  { from, to }: Period,
): SelectQueryBuilder<
  KyselyDatabase & { i: KyselyDatabase["PayableInstallment"]; e: KyselyDatabase["Expense"] },
  "i" | "e",
  object
> {
  return db.$kysely
    .selectFrom("PayableInstallment as i")
    .innerJoin("Expense as e", "e.id", "i.expenseId")
    .where("i.deleted_at", "is", null)
    .where("e.deleted_at", "is", null)
    .where("i.dueDate", ">=", sql<Date>`${from + "-01"}::date`)
    .where("i.dueDate", "<", sql<Date>`(${to + "-01"}::date + interval '1 month')::date`);
}

/** Cash out in cents through today by paidOn, irrespective of due date. An active
 * reversal removes the whole payment from its original month, as in payableBalances. */
async function paidMonths(db: FinanceDatabase, { year, now }: Year): Promise<Paid[]> {
  return db.$queryRaw<Paid[]>`
    SELECT to_char(p."paidOn",'YYYY-MM') AS month, sum(a."amountCents")::double precision AS "paidCents"
    FROM "SupplierPayment" p
    JOIN "SupplierPaymentAllocation" a ON a."paymentId"=p.id
    JOIN "PayableInstallment" i ON i.id=a."installmentId"
    JOIN "Expense" e ON e.id=i."expenseId"
    WHERE p.deleted_at IS NULL AND a.deleted_at IS NULL AND i.deleted_at IS NULL AND e.deleted_at IS NULL
      AND p."paidOn" >= ${`${year}-01-01`}::date AND p."paidOn" < ${`${year + 1}-01-01`}::date
      AND p."paidOn" <= ${saoPauloDateOnly(now)}::date
      AND NOT EXISTS (SELECT 1 FROM "SupplierPaymentReversal" r WHERE r."paymentId"=p.id AND r.deleted_at IS NULL)
    GROUP BY 1
  `;
}

const due = sql<number>`sum(i."amountCents")::double precision`.as("dueCents");
const category = sql<string>`coalesce(c.name,'Sem categoria')`.as("category");

export function expenseAnalytics(db: FinanceDatabase): ExpenseAnalytics {
  return {
    async expenseMonths(input) {
      const { year } = input;
      const key = sql<string>`to_char(i."dueDate",'YYYY-MM')`;
      const amounts = await scheduled(db, { from: `${year}-01`, to: `${year}-12` })
        .select([key.as("month"), due])
        .groupBy(key)
        .execute();
      const paid = await paidMonths(db, input);
      return Array.from({ length: MONTHS }, (_unused, index) => {
        const month = `${year}-${String(index + 1).padStart(2, "0")}`;
        return {
          month,
          dueCents: amounts.find((row) => row.month === month)?.dueCents ?? 0,
          paidCents: paid.find((row) => row.month === month)?.paidCents ?? 0,
        };
      });
    },
    // Compare cash flows, retaining finance.analytics's received cents and reversal rules.
    async expenseRevenue(input) {
      const days = await dailyCash(db, {
        from: input.year + "-01-01",
        through:
          saoPauloDateOnly(input.now) < input.year + "-12-31"
            ? saoPauloDateOnly(input.now)
            : input.year + "-12-31",
      });
      return Array.from({ length: MONTHS }, (_unused, index) => {
        const month = `${input.year}-${String(index + 1).padStart(2, "0")}`;
        const totals = { month, receivedCents: 0, paidCents: 0 };
        for (const day of days)
          if (day.day.startsWith(month)) {
            totals.receivedCents += Number(day.received);
            totals.paidCents += Number(day.paid);
          }
        return totals;
      });
    },
    // Percentage of all cents due in the inclusive month range, before any display limit.
    expenseCategories(period) {
      return scheduled(db, period)
        .leftJoin("ExpenseReason as c", "c.id", "e.reasonId")
        .select([
          category,
          due,
          sql<number>`100.0 * sum(i."amountCents")::double precision / sum(sum(i."amountCents")) over ()::double precision`.as(
            "share",
          ),
        ])
        .groupBy("c.id")
        .orderBy("dueCents", "desc")
        .orderBy("c.id")
        .execute();
    },
    // Ten largest category/supplier pairs by total scheduled cents, ties broken by stable IDs.
    largestExpenses(period) {
      const top = 10;
      return scheduled(db, period)
        .leftJoin("ExpenseReason as c", "c.id", "e.reasonId")
        .innerJoin("Supplier as s", "s.id", "e.supplierId")
        .select([category, "s.name as supplier", due])
        .groupBy(["c.id", "s.id"])
        .orderBy("dueCents", "desc")
        .orderBy("c.id")
        .orderBy("s.id")
        .limit(top)
        .execute();
    },
    payablesPosition: (now) => position(db, now),
  };
}

// Current positive balances in cents, including all recorded active allocations just like
// Parcelas a pagar. Total covers all dates. Forward windows overlap and exclude today.
async function position(db: FinanceDatabase, now: Date): Promise<Band[]> {
  const days = sql<number>`"dueDate"::date - ${saoPauloDateOnly(now)}::date`;
  const bands = [
    ["Em aberto", sql`true`],
    ["Hoje", sql`${days}=0`],
    ["Próximos 7 dias", sql`${days} between 1 and 7`],
    ["Próximos 30 dias", sql`${days} between 1 and 30`],
    ["1–30 dias em atraso", sql`${days} between -30 and -1`],
    ["31–60 dias em atraso", sql`${days} between -60 and -31`],
    ["61–90 dias em atraso", sql`${days} between -90 and -61`],
    ["Mais de 90 dias em atraso", sql`${days} < -90`],
  ] as const;
  const balances = payableBalances(db).select(["dueDate", "openCents"]);
  const totals = await db.$kysely
    .with(
      (cte) => cte("balances").materialized(),
      () => balances,
    )
    .selectFrom("balances")
    .where("openCents", ">", 0)
    .select(
      bands.map(([band, condition]) =>
        sql<number>`coalesce(sum("openCents") filter (where ${condition}),0)::double precision`.as(
          band,
        ),
      ),
    )
    .executeTakeFirstOrThrow();
  return Object.entries(totals).map(([band, openCents]) => ({ band, openCents }));
}
