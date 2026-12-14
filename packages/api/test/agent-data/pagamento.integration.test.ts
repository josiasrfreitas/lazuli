import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import { sql } from "kysely";
import { readFacts, validateFacts } from "../../src/agent-data/index.js";
import { staff } from "../support/catalog-probes.js";

void after(() => db.$disconnect());
const date = new Date("2085-01-05T00:00:00Z");
const period = { from: "2085-01", to: "2085-02" };
async function splitPayment(tx: TransactionClient): Promise<void> {
  const payer = await tx.payer.create({ data: { name: "Fixture pagamento analítico" } });
  const order = await tx.order.create({
    data: {
      payerId: payer.id,
      kind: "OTHER",
      startDate: date,
      dueDay: 5,
      principalAmountCents: 10000,
      installmentCount: 2,
      installments: {
        create: [1, 2].map((sequenceNumber) => ({
          sequenceNumber,
          amountCents: 5000,
          dueDate: date,
        })),
      },
    },
    include: { installments: true },
  });
  const payment = await tx.paymentEntry.create({
    data: {
      payerId: payer.id,
      date,
      method: "PIX",
      amountCents: 10000,
      allocations: {
        create: order.installments.map(({ id }) => ({ installmentId: id, amountCents: 5000 })),
      },
    },
    include: { allocations: true },
  });
  const actor = await tx.user.create({
    data: { name: "Fixture", role: "ADMIN", email: randomUUID() + "@example.invalid" },
  });
  await tx.paymentReversal.create({
    data: {
      commandId: randomUUID(),
      commandFingerprint: randomUUID(),
      createdById: actor.id,
      paymentEntryId: payment.id,
      kind: "REFUND",
      refundMethod: "PIX",
      occurredOn: new Date("2085-02-01T00:00:00Z"),
      amountCents: 1250,
      allocations: {
        create: { paymentAllocationId: payment.allocations[0]!.id, amountCents: 1250 },
      },
    },
  });
}

void it("reconciles split payments and later refunds with independent entry SQL and divides by billed per class", async () => {
  const rollback = new Error("rollback");
  await assert.rejects(
    db.$transaction(async (tx) => {
      await splitPayment(tx);
      const db = tx.$kysely;
      const identity = { client: "chat", staffUser: staff("ADMIN") } as const;
      const input = {
        dataset: "recebiveis",
        period,
        groupBy: ["dia", "metodo"],
        measures: ["pagamento.recebido", "pagamento.pagamentos", "pagamento.pagadores_distintos"],
      };
      const request = validateFacts(identity, input);
      assert.ok(request);
      const today = "2085-02-15";
      const rows = await readFacts({ request, db, today });
      const independent = await sql`
        select to_char(day,'YYYY-MM-DD') dia,m.name metodo,(sum(cents)/100.0)::float8 "pagamento.recebido",
        count(entries.id)::int "pagamento.pagamentos", count(distinct payer_id)::int "pagamento.pagadores_distintos"
        from (
        select date as day,method,amount_cents cents,id,payer_id from "PaymentEntry" where deleted_at is null
        union all
        select r.occurred_on,p.method,-r.amount_cents,null,null from payment_reversals r
        join "PaymentEntry" p on p.id=r.payment_entry_id where p.deleted_at is null and r.deleted_at is null
        ) entries join payment_methods m on m.code=entries.method
        where day>=date '2085-01-01' and day<date '2085-03-01'
        group by day,m.name order by day,m.name
      `.execute(db);
      assert.deepEqual(rows, independent.rows);
      assert.deepEqual(
        rows.map((row) => row["pagamento.recebido"]),
        [100, -12.5],
      );
      const ratio = validateFacts(identity, {
        ...input,
        groupBy: ["mes", "turma", "aluno.turma.professor", "turma.estagio.trilha"],
        measures: ["pagamento.recebido", "parcela.previsto"],
        expressions: [
          { as: "taxa", expr: { fn: "div", args: ["pagamento.recebido", "parcela.previsto"] } },
        ],
      });
      assert.ok(ratio);
      const result = await readFacts({ request: ratio, db, today });
      assert.deepEqual(
        result.map((row) => [
          row.turma,
          row["aluno.turma.professor"],
          row["turma.estagio.trilha"],
          row.taxa,
        ]),
        [
          ["Sem turma", "Sem turma", "Sem turma", 1],
          ["Sem turma", "Sem turma", "Sem turma", null],
        ],
      );
      throw rollback;
    }),
    (error) => error === rollback,
  );
});
