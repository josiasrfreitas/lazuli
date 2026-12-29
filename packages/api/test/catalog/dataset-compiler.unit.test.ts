import assert from "node:assert/strict";
import { it } from "node:test";
import { runDataset } from "@lazuli/api";
import type { KyselyDatabase } from "@lazuli/db";
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  type CompiledQuery,
  type QueryId,
  type RootOperationNode,
} from "kysely";
import { staff, unreachableDatabase } from "../support/catalog-probes.js";

// Stop at the builder's compile() boundary. No driver or database executes the statement.
class Capture extends PostgresQueryCompiler {
  statement?: CompiledQuery;
  override compileQuery(node: RootOperationNode, id: QueryId): CompiledQuery {
    this.statement = super.compileQuery(node, id);
    throw new Error("Compilation complete");
  }
}
async function compile(status: string, payer: string): Promise<CompiledQuery> {
  const compiler = new Capture();
  const kysely = new Kysely<KyselyDatabase>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (database) => new PostgresIntrospector(database),
      createQueryCompiler: () => compiler,
    },
  });
  const tx = new Proxy(unreachableDatabase, {
    get(_target, key) {
      if (key === "$kysely") return kysely;
      if (key === "$executeRaw") return (): Promise<number> => Promise.resolve(0);
      throw new Error("Unexpected transaction operation");
    },
  });
  const db = new Proxy(unreachableDatabase, {
    get(_target, key) {
      if (key === "$transaction")
        return (read: (transaction: typeof tx) => Promise<object>): Promise<object> => read(tx);
      throw new Error("Outer client used");
    },
  });
  const result = await runDataset(
    { db, client: "chat", staffUser: staff("ADMIN") },
    {
      dataset: "recebiveis",
      groupBy: ["mes", "pagador"],
      measures: ["saldo", "previsto", "parcelas", "pagadores"],
      filters: [
        { column: "situacao", operator: "eq", value: status },
        { column: "pagador", operator: "eq", value: payer },
      ],
      period: { from: "2023-01", to: "2025-12" },
      sort: { column: "saldo", direction: "desc" },
      limit: 500,
    },
  );
  assert.equal(result.status, "error");
  assert.ok(compiler.statement);
  return compiler.statement;
}
// Reviewed vocabulary for ledgerQuery plus the selected dimensions and measures.
// Include unquoted identifiers in the SQL fragments, not just Kysely's quoted names.
const ledgerNames = `Contract Installment InstallmentAdjustment InstallmentAgreement MaterialOrder
Order OrderBeneficiary Payer PaymentAllocation PaymentEntry Student adjustment_totals agreement allocation allocation_totals
amount_cents cancelled_at collectibleBalanceCents contract_id deleted_at dueDate dueDateSort due_date
expectedAmountCents id installmentId installment_count installment_id kind ledger link material name
onTimeAmountCents orderId order_id origin originalAmountCents owner overdueDays paidAmountCents paidOn
payerId payerName payer_id payment payment_allocation_id payment_entry_id payment_reversal_allocations
payment_reversal_id payment_reversals punctuality_discount_pct quoted_installments reversal reversal_line
scheduleTotal schedule_totals sequenceNumber sequence_number status student_id suspendedUntil suspended_until waived_at
cancelled cents held held_payment known known_payment line made made_payment reason returned`;
const projectionNames =
  "mes pagador pagador_id pagadores parcelas previsto saldo forecast forecastCents chargeCents chargeSource command_id description charges has_charges charge_only bool_or type false in new_due_date agreed_terms filter fixed_discount jsonb_exists numeric role";
const syntax = `and as by case coalesce count date date_trunc desc distinct else end exists float8 from
greatest group inner integer is join json_build_object lateral left like limit max not null on or order round select
sum text then to_char true when where with`;
const allowed = new Set([ledgerNames, projectionNames, syntax].join(" ").split(/\s+/u));
void it("binds approved filter values with fixed ledger and dataset identifiers", async () => {
  let reference: string | undefined;
  for (const [index, status] of ["PAID", "OVERDUE", "UPCOMING", "DUE_THIS_MONTH"].entries()) {
    const payer = `00000000-0000-4000-8000-00000000000${index}`;
    const { sql, parameters } = await compile(status, payer);
    // The fixed status CASE already contains all four labels. The outer filter only binds values.
    const outer = sql.slice(sql.lastIndexOf('from "forecast"'));
    assert.ok(outer.startsWith('from "forecast" where "status" = $6 and "payerId" = $7 '));
    assert.equal(outer.includes(status), false);
    const tokens = sql.replaceAll(/'[^']*'/gu, "").match(/[a-zA-Z_]\w*/gu);
    assert.ok(tokens);
    assert.deepEqual(new Set(tokens), allowed);
    reference ??= sql;
    assert.equal(sql, reference);
    assert.equal(sql.includes(payer), false);
    assert.deepEqual(parameters.slice(-5), [status, payer, "2023-01", "2025-12", 501]);
  }
});
