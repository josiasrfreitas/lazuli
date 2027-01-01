import assert from "node:assert/strict";
import { after, it } from "node:test";
import { createCaller, type Context } from "@lazuli/api";
import { db, type TransactionClient } from "@lazuli/db";
import { ADMIN, TEST_PREFIX, caller } from "../support/dashboard-test-support.js";
import { rolledBack } from "../support/termination-fixture.js";

// 23:30 of 2091-03-09 in São Paulo, already the 10th in UTC.
const NOW = new Date("2091-03-10T02:30:00Z");
const TODAY = "2091-03-09";

void after(() => db.$disconnect());

type Debtor = { payerId: string; studentId: string; installmentIds: string[] };

async function debtor(
  tx: TransactionClient,
  { name, charges }: { name: string; charges: { dueDate: string; amountCents: number }[] },
): Promise<Debtor> {
  const fullName = `${TEST_PREFIX}${name}`;
  const student = await tx.student.create({ data: { fullName, status: "ACTIVE" } });
  const payer = await tx.payer.create({ data: { name: fullName } });
  const contract = await tx.contract.create({
    data: { studentId: student.id, payerId: payer.id, agreedOn: new Date("2091-01-01") },
  });
  const order = await tx.order.create({
    data: {
      contractId: contract.id,
      kind: "TUITION",
      principalAmountCents: charges.reduce((sum, charge) => sum + charge.amountCents, 0),
      startDate: new Date("2091-01-01"),
      dueDay: 1,
      installments: {
        create: charges.map(({ dueDate, amountCents }, index) => ({
          sequenceNumber: index + 1,
          amountCents,
          dueDate: new Date(dueDate),
        })),
      },
    },
    select: { installments: { select: { id: true }, orderBy: { sequenceNumber: "asc" } } },
  });
  return {
    studentId: student.id,
    payerId: payer.id,
    installmentIds: order.installments.map(({ id }) => id),
  };
}

void it("adds each student's debt on the school date, largest first and then by name", async () => {
  await rolledBack(async (tx) => {
    const late = { dueDate: "2091-03-08", amountCents: 10_000 };
    const second = await debtor(tx, { name: "Devedor B", charges: [late] });
    const first = await debtor(tx, { name: "Devedor A", charges: [late] });
    const largest = await debtor(tx, {
      name: "Devedor C",
      charges: [
        { dueDate: "2091-02-07", amountCents: 20_000 },
        late,
        { dueDate: TODAY, amountCents: 50_000 },
        { dueDate: "2091-04-01", amountCents: 50_000 },
      ],
    });
    await debtor(tx, {
      name: "Vence hoje",
      charges: [{ dueDate: TODAY, amountCents: 10_000 }],
    });
    const removed = await debtor(tx, { name: "Removido", charges: [late] });
    await tx.student.update({ where: { id: removed.studentId }, data: { deletedAt: NOW } });
    await tx.paymentEntry.create({
      data: {
        payerId: largest.payerId,
        date: new Date("2091-02-20"),
        amountCents: 5000,
        method: "PIX",
        allocations: { create: { installmentId: largest.installmentIds[0]!, amountCents: 5000 } },
      },
    });

    const rows = await createCaller({
      db: tx as object as Context["db"],
      now: NOW,
      staffUser: ADMIN,
    }).dashboard.overdueStudents();
    const own = rows.filter(({ name }) => name.startsWith(TEST_PREFIX));
    const rest = { status: "ACTIVE", lastNotice: null, score: null, attendance: null };
    assert.deepEqual(own, [
      {
        id: largest.studentId,
        name: `${TEST_PREFIX}Devedor C`,
        balance: 25_000,
        days: 30,
        ...rest,
      },
      { id: first.studentId, name: `${TEST_PREFIX}Devedor A`, balance: 10_000, days: 1, ...rest },
      { id: second.studentId, name: `${TEST_PREFIX}Devedor B`, balance: 10_000, days: 1, ...rest },
    ]);
  });
});

void it("keeps the students in debt away from who does not see contracts", async () => {
  await assert.rejects(caller({ ...ADMIN, role: "SECRETARY" }, NOW).dashboard.overdueStudents(), {
    code: "FORBIDDEN",
  });
});
