import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { db, Prisma, type TransactionClient } from "@lazuli/db";
import {
  addContractMaterialInputSchema,
  financeCreateOrderInputSchema,
  financeUpdateOrderInputSchema,
} from "@lazuli/validators";
import { finance, type FinanceModule } from "../../src/finance/index.js";
import { deleteStudent, previewStudentDeletion } from "../../src/students/deletion.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";
import { restructureFixture } from "../support/restructure-fixture.js";

const NOW = new Date("2026-12-26T12:00:00Z");
const DUE = "2026-12-31";
const AMOUNT_CENTS = 9900;
const POLL_MS = 20;
const OPTIONS = { timeout: 30_000 };
const REASON = "Cadastro repetido";
void before(ensureAdminUser);
void after(() => db.$disconnect());

/** Committed, because two transactions have to meet over the same rows. */
type Records = {
  /** Has a finished contract and a charge without contract. */
  studentId: string;
  contractId: string;
  payerId: string;
  /** Has no contract; the charge below may be moved to them. */
  otherId: string;
  orderId: string;
  installmentId: string;
  stageId: string;
};
type Write = (service: FinanceModule, records: Records) => Promise<object>;

const pause = (): Promise<void> =>
  new Promise((resolve) => {
    globalThis.setTimeout(resolve, POLL_MS);
  });

const looseCharge = (
  studentId: string,
  parties: object,
): Parameters<FinanceModule["createOrder"]>[0] =>
  financeCreateOrderInputSchema.parse({
    commandId: randomUUID(),
    kind: "OTHER",
    description: "Prova",
    beneficiaryStudentIds: [studentId],
    principalAmountCents: AMOUNT_CENTS,
    firstDueDate: DUE,
    ...parties,
  });

const existing = (payerId: string): { payer: { mode: "existing"; payerId: string } } => ({
  payer: { mode: "existing", payerId },
});

async function committed(work: (records: Records) => Promise<void>): Promise<void> {
  const key = randomUUID();
  const { id: otherId } = await db.student.create({ data: { fullName: `Fixture ${key}` } });
  const product = await db.productLine.create({
    data: {
      key,
      name: key,
      tracks: {
        create: {
          name: key,
          stages: { create: { name: "Essentials 1", internalCode: "E1", sequence: 1 } },
        },
      },
    },
    include: { tracks: { include: { stages: true } } },
  });
  const { contractId, studentId, payerId } = await db.$transaction((tx) => restructureFixture(tx));
  const { order, installments } = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createOrder(looseCharge(studentId, existing(payerId))),
  );
  const track = product.tracks[0]!;
  try {
    await work({
      studentId,
      contractId,
      payerId,
      otherId,
      orderId: order.id,
      installmentId: installments[0]!.id,
      stageId: track.stages[0]!.id,
    });
  } finally {
    const deletedAt = {};
    const orders = { OR: [{ contractId }, { payerId }], deletedAt };
    const rows = await db.order.findMany({ where: orders, select: { id: true } });
    const orderId = { in: rows.map(({ id }) => id) };
    const installment = { orderId };
    await db.paymentAllocation.deleteMany({ where: { installment, deletedAt } });
    await db.paymentEntry.deleteMany({ where: { payerId, deletedAt } });
    await db.installmentAdjustment.deleteMany({ where: { installment, deletedAt } });
    await db.installment.deleteMany({ where: { orderId, deletedAt } });
    await db.orderBeneficiary.deleteMany({ where: { orderId, deletedAt } });
    await db.materialOrderItem.deleteMany({ where: { orderId } });
    await db.materialOrder.deleteMany({ where: { orderId } });
    await db.order.deleteMany({ where: orders });
    await db.enrollmentFeeCommand.deleteMany({ where: { contractId } });
    await db.contractBook.deleteMany({ where: { contractId } });
    await db.contract.deleteMany({ where: { id: contractId, deletedAt } });
    await db.student.deleteMany({ where: { id: { in: [studentId, otherId] }, deletedAt } });
    await db.payer.delete({ where: { id: payerId } });
    await db.stage.deleteMany({ where: { trackId: track.id } });
    await db.track.delete({ where: { id: track.id } });
    await db.productLine.delete({ where: { id: product.id } });
  }
}

/** The school's prices exist only inside the transaction, so other tests never see them. */
async function sellBook(
  tx: TransactionClient,
  { stageId, ...parties }: { stageId: string } & Record<string, string | object>,
): Promise<object> {
  const where = { id: "singleton" };
  const before = await tx.financeSettings.findUnique({ where });
  const prices = {
    adultMaterialCashPriceCents: AMOUNT_CENTS,
    childMaterialCashPriceCents: AMOUNT_CENTS,
    materialCardFeeRates: Prisma.DbNull,
    materialCardFeePct: 0,
    adultMaterialInstallments: 1,
    adultMaterialInstallmentCents: AMOUNT_CENTS,
    childMaterialInstallments: 1,
    childMaterialInstallmentCents: AMOUNT_CENTS,
  };
  await tx.financeSettings.upsert({ where, create: { ...where, ...prices }, update: prices });
  const service = finance(tx, ADMIN.id);
  const price = await service.readMaterialPrice();
  const sold = await service.addContractMaterial(
    addContractMaterialInputSchema.parse({
      commandId: randomUUID(),
      firstDueDate: DUE,
      ...parties,
      material: {
        stageIds: [stageId],
        category: "ADULT",
        payment: "CASH",
        installmentCount: 1,
        quoteVersion: price!.adult.version,
        expectedTotalCents: AMOUNT_CENTS,
        schedule: [{ externalInstallments: 1 }],
      },
    }),
    NOW,
  );
  await (before
    ? tx.financeSettings.update({
        where,
        data: { ...before, materialCardFeeRates: before.materialCardFeeRates ?? Prisma.DbNull },
      })
    : tx.financeSettings.delete({ where }));
  return sold;
}

const backend = async (tx: TransactionClient): Promise<number> => {
  const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
  return row!.pid;
};

const isBlocking = async (pid: number): Promise<boolean> => {
  const [row] = await db.$queryRaw<{ waiting: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))
    ) AS waiting
  `;
  return row!.waiting;
};

/** Runs `second` while `first` is still open and commits `first` only once `second` waits for it. */
async function whileOpen(
  first: (tx: TransactionClient) => Promise<object>,
  second: () => Promise<object>,
): Promise<PromiseSettledResult<object>> {
  const { settled } = await db.$transaction(async (tx) => {
    await first(tx);
    const pid = await backend(tx);
    let done = false;
    const running = Promise.allSettled([second()]).finally(() => {
      done = true;
    });
    for (;;) {
      if (done || (await isBlocking(pid))) return { settled: running };
      await pause();
    }
  }, OPTIONS);
  const [result] = await settled;
  return result;
}

const version = async (id: string): Promise<string> => {
  const preview = await db.$transaction((tx) =>
    previewStudentDeletion({ database: tx, id, now: NOW }),
  );
  return preview.version;
};

const activeDebts = async (studentId: string): Promise<number> => {
  const student = { studentId, student: { deletedAt: { not: null } } };
  return db.installment.count({
    where: {
      order: { OR: [{ contract: student }, { beneficiaries: { some: student } }], deletedAt: null },
    },
  });
};

type Case = {
  name: string;
  /** Who is deleted meanwhile. */
  victim: "studentId" | "otherId";
  write: (tx: TransactionClient, records: Records) => Promise<object>;
  /** What the write says when the deletion came first. */
  refused: RegExp;
  /** What the deletion says when the write came first. */
  kept?: RegExp;
};

const on =
  (work: Write): Case["write"] =>
  (tx, records) =>
    work(finance(tx, ADMIN.id), records);

const edited = (
  records: Records,
  { to, amountCents }: { to: string; amountCents: number },
): Parameters<FinanceModule["updateOrder"]>[0] =>
  financeUpdateOrderInputSchema.parse({
    orderId: records.orderId,
    kind: "OTHER",
    description: "Prova",
    beneficiaryStudentIds: [to],
    principalAmountCents: amountCents,
    firstDueDate: DUE,
    seen: {
      kind: "OTHER",
      beneficiaryStudentId: records.studentId,
      principalAmountCents: AMOUNT_CENTS,
      installmentCount: 1,
      firstDueDate: DUE,
      description: "Prova",
    },
  });

const CHANGED = /O cadastro mudou depois da conferência/u;
const CASES: Case[] = [
  {
    name: "a charge without contract",
    victim: "otherId",
    write: on((service, { otherId, payerId }) =>
      service.createOrder(looseCharge(otherId, existing(payerId))),
    ),
    refused: /Aluno nao encontrado/u,
  },
  {
    name: "a book without contract",
    victim: "otherId",
    write: (tx, { otherId, payerId, stageId }) =>
      sellBook(tx, { stageId, studentId: otherId, ...existing(payerId) }),
    refused: /Aluno nao encontrado/u,
  },
  {
    name: "a charge moved to the student",
    victim: "otherId",
    write: on((service, records) =>
      service.updateOrder(edited(records, { to: records.otherId, amountCents: AMOUNT_CENTS })),
    ),
    refused: /Aluno nao encontrado/u,
  },
  {
    name: "a charge moved away from the student",
    victim: "studentId",
    write: on((service, records) =>
      service.updateOrder(edited(records, { to: records.otherId, amountCents: AMOUNT_CENTS })),
    ),
    refused: /Pedido nao encontrado/u,
  },
  {
    name: "a corrected charge",
    victim: "studentId",
    write: on((service, records) =>
      service.updateOrder(edited(records, { to: records.studentId, amountCents: 20_000 })),
    ),
    refused: /Pedido nao encontrado/u,
  },
  {
    name: "a charge in the contract",
    victim: "studentId",
    write: on((service, { studentId, contractId }) =>
      service.createOrder(looseCharge(studentId, { contractId })),
    ),
    refused: /Contrato não encontrado/u,
  },
  {
    name: "a book in the contract",
    victim: "studentId",
    write: (tx, { contractId, stageId }) => sellBook(tx, { stageId, contractId }),
    refused: /Contrato indisponível/u,
  },
  {
    name: "an enrollment fee",
    victim: "studentId",
    write: on((service, { contractId }) =>
      service.setContractEnrollmentFee(
        {
          commandId: randomUUID(),
          contractId,
          seen: null,
          fee: { amountCents: AMOUNT_CENTS, dueDate: DUE },
        },
        NOW,
      ),
    ),
    refused: /Contrato não encontrado/u,
  },
  {
    name: "a receipt",
    victim: "studentId",
    write: on((service, { payerId, installmentId }) =>
      service.registerPayment({
        commandId: randomUUID(),
        payerId,
        date: new Date("2026-12-26"),
        amountCents: AMOUNT_CENTS,
        method: "PIX",
        allocations: [{ installmentId, amountCents: AMOUNT_CENTS }],
      }),
    ),
    refused: /Parcela nao encontrada/u,
    kept: /Este aluno tem pagamento registrado/u,
  },
];

const message = (result: PromiseSettledResult<object>): string => {
  assert.equal(result.status, "rejected", "the second transaction should have been refused");
  return (result.reason as Error).message;
};

for (const { name, victim, write, refused, kept = CHANGED } of CASES)
  void describe(`${name} and the deletion of the student at once`, () => {
    void it("refuses the write when the deletion came first", async () => {
      await committed(async (records) => {
        const id = records[victim];
        const values = { id, version: await version(id), reason: REASON };
        const result = await whileOpen(
          (tx) => deleteStudent({ database: tx, values, now: NOW }),
          () => db.$transaction((tx) => write(tx, records), OPTIONS),
        );
        assert.match(message(result), refused);
        assert.equal(await activeDebts(id), 0);
      });
    });

    void it("refuses the deletion when the write came first", async () => {
      await committed(async (records) => {
        const id = records[victim];
        const values = { id, version: await version(id), reason: REASON };
        const result = await whileOpen(
          (tx) => write(tx, records),
          () => db.$transaction((tx) => deleteStudent({ database: tx, values, now: NOW }), OPTIONS),
        );
        assert.match(message(result), kept);
        assert.ok(await db.student.findUnique({ where: { id } }));
      });
    });
  });

void it("deletes the student after a removal that already held the charge", async () => {
  await committed(async ({ studentId, orderId }) => {
    const values = { id: studentId, version: await version(studentId), reason: REASON };
    let deletion: Promise<PromiseSettledResult<object>[]> | undefined;
    await db.$transaction(async (tx) => {
      // The first lock of a removal; the installments come next, after the deletion started.
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
      const pid = await backend(tx);
      deletion = Promise.allSettled([
        db.$transaction((other) => deleteStudent({ database: other, values, now: NOW }), OPTIONS),
      ]);
      while (!(await isBlocking(pid))) await pause();
      await finance(tx, ADMIN.id).cancelCharge(
        { orderId, reason: "Lançada em dobro", commandId: randomUUID() },
        NOW,
      );
    }, OPTIONS);
    const [result] = await deletion!;
    assert.match(message(result!), CHANGED);
  });
});
