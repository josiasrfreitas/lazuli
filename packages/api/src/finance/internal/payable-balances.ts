import { sql, type SelectQueryBuilder } from "kysely";
import type { KyselyDatabase } from "@lazuli/db";
import type { FinanceDatabase } from "./shared.js";

export type PayableBalance = {
  id: string;
  expenseId: string;
  amountCents: number;
  supplierId: string;
  supplier: string;
  reason: string;
  dueDate: string;
  recurring: boolean;
  competence: string;
  hasPaymentHistory: boolean;
  openCents: number;
};

export function payableBalances(
  db: FinanceDatabase,
): SelectQueryBuilder<KyselyDatabase & { balance: PayableBalance }, "balance", object> {
  const rows = db.$kysely
    .selectFrom("PayableInstallment as i")
    .innerJoin("Expense as e", "e.id", "i.expenseId")
    .innerJoin("Supplier as s", "s.id", "e.supplierId")
    .where("i.deleted_at", "is", null)
    .where("e.deleted_at", "is", null)
    .select([
      "i.id",
      "i.expenseId",
      "i.amountCents",
      "e.supplierId",
      "s.name as supplier",
      "e.reasonText as reason",
    ])
    .select([
      sql<string>`i."dueDate"::text`.as("dueDate"),
      sql<boolean>`i."occurrenceCompetence" IS NOT NULL`.as("recurring"),
      sql<string>`COALESCE(i."occurrenceCompetence", e.competence)::text`.as("competence"),
    ])
    .select((eb) => {
      const allocations = eb
        .selectFrom("SupplierPaymentAllocation as a")
        .innerJoin("SupplierPayment as p", "p.id", "a.paymentId")
        .whereRef("a.installmentId", "=", "i.id")
        .where("a.deleted_at", "is", null)
        .where("p.deleted_at", "is", null);
      const allocated = allocations
        .where((inner) =>
          inner.not(
            inner.exists(
              inner
                .selectFrom("SupplierPaymentReversal as r")
                .select("r.id")
                .whereRef("r.paymentId", "=", "p.id")
                .where("r.deleted_at", "is", null),
            ),
          ),
        )
        .select((inner) => inner.fn.sum("a.amountCents").as("paid"));
      return [
        eb.exists(allocations.select("a.id")).$castTo<boolean>().as("hasPaymentHistory"),
        sql<number>`(i."amountCents" - coalesce(${allocated}, 0))::int`.as("openCents"),
      ];
    });
  return db.$kysely.selectFrom(rows.as("balance"));
}
