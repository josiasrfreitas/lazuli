import { finance } from "../../src/finance/index.js";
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
async function splitPayment(tx: TransactionClient): Promise<{
  payment: { id: string; payerId: string; allocations: { id: string }[] };
  order: { id: string };
  actor: { id: string };
}> {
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
  const cancelled = await tx.paymentEntry.create({
    data: {
      payerId: payer.id,
      date,
      method: "PIX",
      amountCents: 2000,
      allocations: { create: { installmentId: order.installments[0]!.id, amountCents: 2000 } },
    },
    include: { allocations: true },
  });
  await tx.paymentReversal.create({
    data: {
      commandId: randomUUID(),
      commandFingerprint: randomUUID(),
      createdById: actor.id,
      paymentEntryId: cancelled.id,
      kind: "CANCELLATION",
      occurredOn: new Date("2085-02-02T00:00:00Z"),
      amountCents: 2000,
      allocations: {
        create: { paymentAllocationId: cancelled.allocations[0]!.id, amountCents: 2000 },
      },
    },
  });
  await tx.paymentReversal.create({
    data: {
      commandId: randomUUID(),
      commandFingerprint: randomUUID(),
      createdById: actor.id,
      paymentEntryId: payment.id,
      kind: "REFUND",
      refundMethod: "CASH",
      occurredOn: new Date("2085-02-01T00:00:00Z"),
      amountCents: 1250,
      allocations: {
        create: { paymentAllocationId: payment.allocations[0]!.id, amountCents: 1250 },
      },
    },
  });
  return { payment, order, actor };
}

void it("dates daily cash at São Paulo midnight and attributes cash refunds to the original Pix", async () => {
  const rollback = new Error("rollback");
  await assert.rejects(
    db.$transaction(async (tx) => {
      const { actor } = await splitPayment(tx);
      const reports = finance(tx, actor.id);
      // Read daily cash through the public year-to-date series at each boundary.
      for (const [instant, january, february] of [
        ["2085-01-05T02:59:59Z", 0, 0],
        ["2085-01-05T03:00:00Z", 10000, 0],
        ["2085-02-01T02:59:59Z", 10000, 0],
        ["2085-02-01T03:00:00Z", 10000, -1250],
        ["2085-02-02T03:00:00Z", 10000, -1250],
      ] as const) {
        const input = { year: 2085, now: new Date(instant) };
        const series = await reports.expenseRevenue(input);
        assert.deepEqual(
          series.slice(0, 2).map((row) => row.receivedCents),
          [january, february],
        );
      }
      const before = await reports.analytics({ year: 2085, now: new Date("2085-02-01T02:59:59Z") });
      const afterMidnight = await reports.analytics({
        year: 2085,
        now: new Date("2085-02-01T03:00:00Z"),
      });
      assert.equal(before.receivedCents, 10000);
      assert.deepEqual(
        afterMidnight.methods.map(({ method, receivedCents }) => [method, receivedCents]),
        [["PIX", 8750]],
      );
      throw rollback;
    }),
    (error) => error === rollback,
  );
});

void it("reconciles split payments and refunds and backdated cancellations with independent SQL", async () => {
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
        select case when r.kind='CANCELLATION' then p.date else r.occurred_on end,p.method,-r.amount_cents,null,null from payment_reversals r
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
      for (const value of ["Pix", "Dinheiro"]) {
        const filtered = validateFacts(identity, {
          ...input,
          filters: [{ column: "metodo", operator: "eq", value }],
        });
        assert.ok(filtered);
        assert.deepEqual(
          await readFacts({ request: filtered, db, today }),
          value === "Pix" ? rows : [],
        );
      }
      const ratio = validateFacts(identity, {
        ...input,
        groupBy: ["mes", "turma", "aluno.turma.professor", "turma.estagio.trilha"],
        measures: ["parcela.taxa_recebimento"],
      });
      assert.ok(ratio);
      const result = await readFacts({ request: ratio, db, today });
      assert.deepEqual(
        result.map((row) => [
          row.turma,
          row["aluno.turma.professor"],
          row["turma.estagio.trilha"],
          row["parcela.taxa_recebimento"],
        ]),
        [["Sem turma", "Sem turma (sem professor)", "Sem turma", 87.5]],
      );
      throw rollback;
    }),
    (error) => error === rollback,
  );
});

void it("reproduces T1 at 65.09% including advance and late payments only through the clock", async () => {
  const rollback = new Error("rollback");
  await assert.rejects(
    db.$transaction(async (tx) => {
      const payer = await tx.payer.create({ data: { name: "Fixture T1" } });
      const dueDate = new Date("2086-11-05T00:00:00Z");
      const order = await tx.order.create({
        data: {
          payerId: payer.id,
          kind: "OTHER",
          startDate: dueDate,
          dueDay: 5,
          principalAmountCents: 71612,
          installmentCount: 1,
          installments: { create: { sequenceNumber: 1, amountCents: 71612, dueDate } },
        },
        include: { installments: true },
      });
      for (const [day, amountCents] of [
        ["2086-10-21", 20000],
        ["2086-12-12", 26612],
        ["2086-12-15", 25000],
      ] as const) {
        await tx.paymentEntry.create({
          data: {
            payerId: payer.id,
            method: "PIX",
            date: new Date(day),
            amountCents,
            allocations: { create: { installmentId: order.installments[0]!.id, amountCents } },
          },
        });
      }
      const request = validateFacts(
        { client: "chat", staffUser: staff("ADMIN") },
        {
          dataset: "recebiveis",
          period: { from: "2086-11", to: "2086-11" },
          groupBy: [],
          measures: ["parcela.taxa_recebimento"],
        },
      );
      assert.ok(request);
      for (const [today, expected] of [
        ["2086-11-04", null],
        ["2086-12-14", 65.09],
        ["2086-12-15", 100],
      ] as const) {
        const rows = await readFacts({ request, db: tx.$kysely, today });
        assert.equal(rows[0]?.["parcela.taxa_recebimento"], expected);
      }
      throw rollback;
    }),
    (error) => error === rollback,
  );
});
void it("keeps unallocated cash and dates refunds independently of order and payer visibility", async () => {
  const rollback = new Error("rollback");
  await assert.rejects(
    db.$transaction(async (tx) => {
      const { payment, order, actor } = await splitPayment(tx);
      await tx.paymentEntry.create({
        data: { payerId: payment.payerId, date, method: "PIX", amountCents: 500 },
      });
      await tx.paymentReversal.create({
        data: {
          commandId: randomUUID(),
          commandFingerprint: randomUUID(),
          createdById: actor.id,
          paymentEntryId: payment.id,
          kind: "REFUND",
          refundMethod: "PIX",
          occurredOn: new Date("2085-01-20"),
          amountCents: 1000,
          allocations: {
            create: { paymentAllocationId: payment.allocations[1]!.id, amountCents: 1000 },
          },
        },
      });
      await tx.order.update({ where: { id: order.id }, data: { deletedAt: date } });
      await tx.payer.update({ where: { id: payment.payerId }, data: { deletedAt: date } });
      const dashboard = await finance(tx, actor.id).analytics({
        year: 2085,
        now: new Date("2085-02-01T03:00:00Z"),
      });
      assert.deepEqual(
        dashboard.months.slice(0, 2).map((month) => month.receivedCents),
        [9500, -1250],
      );
      const request = validateFacts(
        { client: "chat", staffUser: staff("ADMIN") },
        {
          dataset: "recebiveis",
          period,
          groupBy: ["mes"],
          measures: ["pagamento.recebido"],
        },
      );
      assert.ok(request);
      const rows = await readFacts({ request, db: tx.$kysely, today: "2085-02-01" });
      assert.deepEqual(
        rows.map((row) => row["pagamento.recebido"]),
        [95, -12.5],
      );
      throw rollback;
    }),
    (error) => error === rollback,
  );
});
