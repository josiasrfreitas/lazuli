import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { createCaller } from "@lazuli/api";
import { db, type TransactionClient } from "@lazuli/db";
import { financeCreateOrderInputSchema } from "@lazuli/validators";
import { finance, type FinanceModule } from "../../src/finance/index.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";
import { restructureFixture } from "../support/restructure-fixture.js";

const NOW = new Date("2026-12-26T12:00:00Z");
void after(() => db.$disconnect());

type Fixture = Awaited<ReturnType<typeof restructureFixture>>;

/** The fixture contract ran from 2025-01-01 to 2025-05-01, so it is finished at NOW. */
async function scenario(
  work: (input: { tx: TransactionClient; service: FinanceModule } & Fixture) => Promise<void>,
): Promise<void> {
  const sentinel = new Error("rollback");
  await ensureAdminUser();
  await assert.rejects(
    db.$transaction(
      async (tx) => {
        await work({ tx, service: finance(tx, ADMIN.id), ...(await restructureFixture(tx)) });
        throw sentinel;
      },
      { timeout: 30_000 },
    ),
    (error) => error === sentinel,
  );
}

const charge = (
  studentId: string,
  values: Record<string, string | number | object>,
): Parameters<FinanceModule["createOrder"]>[0] =>
  financeCreateOrderInputSchema.parse({
    kind: "OTHER",
    beneficiaryStudentIds: [studentId],
    principalAmountCents: 9900,
    firstDueDate: "2025-11-17",
    ...values,
  });

const day = (date: Date): string => date.toISOString().slice(0, 10);

async function pay(
  tx: TransactionClient,
  input: { payerId: string; orderId: string; amountCents: number },
): Promise<{ entryId: string; allocationId: string }> {
  const line = await tx.installment.findFirstOrThrow({ where: { orderId: input.orderId } });
  const entry = await tx.paymentEntry.create({
    data: {
      payerId: input.payerId,
      date: new Date("2026-12-20"),
      amountCents: input.amountCents,
      method: "PIX",
      allocations: { create: { installmentId: line.id, amountCents: input.amountCents } },
    },
    include: { allocations: true },
  });
  return { entryId: entry.id, allocationId: entry.allocations[0]!.id };
}

void it("posts a past charge on any day without a contract", async () => {
  await scenario(async ({ service, studentId, payerId }) => {
    const { order, installments, beneficiaries } = await service.createOrder(
      charge(studentId, {
        payer: { mode: "existing", payerId },
        principalAmountCents: 10_000,
        installmentCount: 3,
        firstDueDate: "2025-12-31",
      }),
    );
    assert.equal(order.contractId, null);
    assert.equal(order.payerId, payerId);
    assert.equal(order.dueDay, 31);
    assert.deepEqual(
      installments.map((row) => [day(row.dueDate), row.amountCents]),
      [
        ["2025-12-31", 3333],
        ["2026-01-31", 3333],
        ["2026-02-28", 3334],
      ],
    );
    assert.deepEqual(
      beneficiaries.map((row) => row.studentId),
      [studentId],
    );
    const summary = await service.studentSummary({ studentId, now: NOW });
    assert.equal(summary.overdueCents, 20_001);
  });
});

void it("links charges of every loose kind to a finished contract, once per command", async () => {
  await scenario(async ({ tx, service, studentId, payerId, contractId }) => {
    for (const kind of ["OTHER", "TUITION", "ENROLLMENT_FEE"]) {
      const values = charge(studentId, { kind, contractId, commandId: randomUUID() });
      const first = await service.createOrder(values);
      assert.equal(first.order.contractId, contractId);
      assert.equal(first.order.payerId, payerId);
      assert.deepEqual(first.beneficiaries, []);
      assert.deepEqual(await service.createOrder(values), first);
      await assert.rejects(
        service.createOrder({ ...values, principalAmountCents: 9901 }),
        /dados diferentes/,
      );
      assert.equal(await tx.order.count({ where: { commandId: values.commandId! } }), 1);
    }
    const summary = await service.studentSummary({ studentId, now: NOW });
    assert.equal(summary.overdueCents, 10_001 + 3 * 9900);
    const terms = summary.contracts[0]?.draftTerms;
    assert.deepEqual(terms?.tuitionInstallmentsCents, [10_001]);
    assert.equal(terms?.enrollmentFeeCents, 9900);
    const { rows } = await service.listContracts({ page: 1, studentId, now: NOW });
    assert.equal(rows[0]?.principalAmountCents, 19_901);
    assert.equal(rows[0]?.installmentCount, 2);
    assert.equal(rows[0]?.status, "INADIMPLENTE");
  });
});

void it("refuses another student's contract, a terminated contract and a second fee", async () => {
  await scenario(async ({ tx, service, studentId, contractId }) => {
    const linked = { contractId, commandId: randomUUID() };
    const other = await tx.student.create({
      data: { fullName: "Outro aluno fictício", status: "ACTIVE" },
    });
    await assert.rejects(service.createOrder(charge(other.id, linked)), /outro aluno/);
    await service.createOrder(charge(studentId, { ...linked, kind: "ENROLLMENT_FEE" }));
    await assert.rejects(
      service.createOrder(
        charge(studentId, { ...linked, commandId: randomUUID(), kind: "ENROLLMENT_FEE" }),
      ),
      /já tem taxa de matrícula/,
    );
    await tx.contract.update({
      where: { id: contractId },
      data: {
        terminatedAt: NOW,
        terminationCommandId: randomUUID(),
        terminationFingerprint: "fixture",
        terminationSnapshot: {},
      },
    });
    await assert.rejects(
      service.createOrder(charge(studentId, { ...linked, commandId: randomUUID() })),
      /rescindido/,
    );
  });
});

void it("adds, changes and removes the fee of an existing contract", async () => {
  await scenario(async ({ tx, service, contractId }) => {
    const fee = { amountCents: 12_500, dueDate: "2025-01-31" };
    const added = await service.setContractEnrollmentFee({ contractId, fee }, NOW);
    assert.deepEqual([added.change, added.before, added.after], ["ADDED", null, fee]);
    const again = await service.setContractEnrollmentFee({ contractId, fee }, NOW);
    assert.equal(again.change, "UNCHANGED");
    const next = { amountCents: 8000, dueDate: "2026-02-07" };
    const changed = await service.setContractEnrollmentFee({ contractId, fee: next }, NOW);
    assert.deepEqual([changed.change, changed.before], ["CHANGED", fee]);
    const order = await tx.order.findFirstOrThrow({
      where: { contractId, kind: "ENROLLMENT_FEE" },
      include: { installments: true },
    });
    assert.equal(order.principalAmountCents, 8000);
    assert.equal(order.dueDay, 7);
    assert.deepEqual(
      order.installments.map((row) => [row.amountCents, day(row.dueDate)]),
      [[8000, "2026-02-07"]],
    );
    const removal = { contractId, fee: null, reason: "Isenção acordada" };
    const first = await service.setContractEnrollmentFee(removal, NOW);
    const repeated = await service.setContractEnrollmentFee(removal, NOW);
    assert.deepEqual([first.change, repeated.change], ["REMOVED", "UNCHANGED"]);
    const removed = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
    assert.equal(removed.cancelledReason, "Isenção acordada");
    const readded = await service.setContractEnrollmentFee({ contractId, fee }, NOW);
    assert.equal(readded.change, "ADDED");
  });
});

void it("requires reversing the payment before removing the fee or going below it", async () => {
  await scenario(async ({ tx, service, contractId, payerId }) => {
    const fee = { amountCents: 12_500, dueDate: "2026-12-10" };
    await service.setContractEnrollmentFee({ contractId, fee }, NOW);
    const order = await tx.order.findFirstOrThrow({
      where: { contractId, kind: "ENROLLMENT_FEE" },
    });
    const { entryId, allocationId } = await pay(tx, {
      payerId,
      orderId: order.id,
      amountCents: 5000,
    });
    const removal = { contractId, fee: null, reason: "Isenção acordada" };
    await assert.rejects(
      service.setContractEnrollmentFee(removal, NOW),
      /Estorne o pagamento antes de remover/,
    );
    await assert.rejects(
      service.setContractEnrollmentFee({ contractId, fee: { ...fee, amountCents: 4999 } }, NOW),
      /menor do que o já recebido/,
    );
    const raised = { amountCents: 13_000, dueDate: "2027-01-08" };
    const changed = await service.setContractEnrollmentFee({ contractId, fee: raised }, NOW);
    assert.equal(changed.change, "CHANGED");
    await service.reversePayment(
      {
        commandId: randomUUID(),
        paymentEntryId: entryId,
        kind: "CANCELLATION",
        seenAvailableCents: 5000,
        allocations: [{ paymentAllocationId: allocationId, amountCents: 5000 }],
      },
      NOW,
    );
    const removed = await service.setContractEnrollmentFee(removal, NOW);
    assert.equal(removed.change, "REMOVED");
  });
});

void it("records a fee change in the activity log and nothing when it stays the same", async () => {
  await ensureAdminUser();
  const { contractId, studentId, payerId } = await db.$transaction((tx) => restructureFixture(tx));
  const caller = createCaller({ db, staffUser: ADMIN, now: NOW });
  const activity = { subjectId: contractId, action: "finance.setContractEnrollmentFee" };
  try {
    const input = { contractId, fee: { amountCents: 12_500, dueDate: "2026-02-07" } };
    await caller.finance.setContractEnrollmentFee(input);
    await caller.finance.setContractEnrollmentFee(input);
    const events = await db.activityEvent.findMany({ where: activity });
    assert.equal(events.length, 1);
    assert.match(events[0]?.description ?? "", /125,00, vencimento em 07\/02\/2026/);
  } finally {
    await db.activityEvent.deleteMany({ where: activity });
    await db.installment.deleteMany({ where: { order: { contractId } } });
    await db.order.deleteMany({ where: { contractId } });
    await db.contract.delete({ where: { id: contractId } });
    await db.student.delete({ where: { id: studentId } });
    await db.payer.delete({ where: { id: payerId } });
  }
});
