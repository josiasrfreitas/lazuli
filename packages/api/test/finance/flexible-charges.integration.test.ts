import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { createCaller } from "@lazuli/api";
import { db, type TransactionClient } from "@lazuli/db";
import {
  financeCreateOrderInputSchema,
  financeInstallmentsInputSchema,
  financeUpdateOrderInputSchema,
} from "@lazuli/validators";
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
    commandId: randomUUID(),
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

void it("accepts 121 installments and says it is unusual, on the first answer and on a retry", async () => {
  await scenario(async ({ service, studentId, payerId }) => {
    const parties = { payer: { mode: "existing", payerId }, principalAmountCents: 12_100 };
    const many = charge(studentId, { ...parties, installmentCount: 121 });
    const created = await service.createOrder(many);
    assert.equal(created.installments.length, 121);
    assert.match(created.order.notice ?? "", /121 parcelas/);
    assert.deepEqual(await service.createOrder(many), created);
    const usual = await service.createOrder(
      charge(studentId, { ...parties, installmentCount: 120 }),
    );
    assert.equal(usual.order.notice, null);
    const fixed = await service.updateOrder(
      correction(studentId, {
        order: usual.order,
        seen: { installmentCount: 120 },
        installmentCount: 121,
      }),
    );
    assert.match(fixed.order.notice ?? "", /121 parcelas/);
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
      assert.equal(await tx.order.count({ where: { commandId: values.commandId } }), 1);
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

void it("refuses another student's contract and a second fee", async () => {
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
  });
});

type Order = Awaited<ReturnType<FinanceModule["createOrder"]>>["order"];
type FeeInput = Parameters<FinanceModule["setContractEnrollmentFee"]>[0];
type Fee = FeeInput["fee"];

/** A new intention over the fee that was on screen. */
const setFee = (contractId: string, { seen, fee }: { seen: Fee; fee: Fee }): FeeInput => ({
  commandId: randomUUID(),
  contractId,
  fee,
  seen,
  ...(fee ? {} : { reason: "Isenção acordada" }),
});

void it("adds, changes and removes the fee of an existing contract", async () => {
  await scenario(async ({ tx, service, contractId }) => {
    const fee = { amountCents: 12_500, dueDate: "2025-01-31" };
    const adding = setFee(contractId, { seen: null, fee });
    const added = await service.setContractEnrollmentFee(adding, NOW);
    assert.deepEqual([added.change, added.before, added.after], ["ADDED", null, fee]);
    const again = await service.setContractEnrollmentFee(adding, NOW);
    assert.equal(again.change, "UNCHANGED");
    const next = { amountCents: 8000, dueDate: "2026-02-07" };
    const changed = await service.setContractEnrollmentFee(
      setFee(contractId, { seen: fee, fee: next }),
      NOW,
    );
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
    const removal = setFee(contractId, { seen: next, fee: null });
    const first = await service.setContractEnrollmentFee(removal, NOW);
    const repeated = await service.setContractEnrollmentFee(removal, NOW);
    assert.deepEqual([first.change, repeated.change], ["REMOVED", "UNCHANGED"]);
    const removed = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
    assert.equal(removed.cancelledReason, "Isenção acordada");
    const readded = await service.setContractEnrollmentFee(
      setFee(contractId, { seen: null, fee }),
      NOW,
    );
    assert.equal(readded.change, "ADDED");
  });
});

void it("never brings a removed fee back when an old request arrives again", async () => {
  await scenario(async ({ tx, service, contractId }) => {
    const send = (input: FeeInput): ReturnType<typeof service.setContractEnrollmentFee> =>
      service.setContractEnrollmentFee(input, NOW);
    const open = (): Promise<number> =>
      tx.order.count({ where: { contractId, kind: "ENROLLMENT_FEE", cancelledAt: null } });
    const fee = { amountCents: 12_500, dueDate: "2025-01-31" };
    const raised = { ...fee, amountCents: 20_000 };
    const adding = setFee(contractId, { seen: null, fee });
    const raising = setFee(contractId, { seen: fee, fee: raised });
    const removing = setFee(contractId, { seen: fee, fee: null });
    await send(adding);
    await send(raising);
    await send(setFee(contractId, { seen: raised, fee }));
    // The fee is again what this request saw, but it was already answered.
    await assert.rejects(send(raising), /já foi atendido/);
    await send(removing);
    await assert.rejects(send(adding), /já foi atendido/);
    assert.equal(await open(), 0);
    await assert.rejects(send({ ...adding, fee: raised }), /dados diferentes/);

    const readded = await send(setFee(contractId, { seen: null, fee }));
    assert.equal(readded.change, "ADDED");
    await assert.rejects(send(removing), /já foi atendido/);
    assert.equal(await open(), 1);
  });
});

void it("tells the second person that the fee changed since the form was opened", async () => {
  await scenario(async ({ tx, service, contractId }) => {
    const fee = { amountCents: 12_500, dueDate: "2025-01-31" };
    await service.setContractEnrollmentFee(setFee(contractId, { seen: null, fee }), NOW);
    const mine = { ...fee, amountCents: 8000 };
    await service.setContractEnrollmentFee(setFee(contractId, { seen: fee, fee: mine }), NOW);
    for (const late of [{ ...fee, amountCents: 9000 }, null])
      await assert.rejects(
        service.setContractEnrollmentFee(setFee(contractId, { seen: fee, fee: late }), NOW),
        /Alguém alterou a taxa/,
      );
    const order = await tx.order.findFirstOrThrow({
      where: { contractId, kind: "ENROLLMENT_FEE", cancelledAt: null },
    });
    assert.equal(order.principalAmountCents, 8000);
  });
});

void it("requires reversing the payment before removing the fee or going below it", async () => {
  await scenario(async ({ tx, service, contractId, payerId }) => {
    const fee = { amountCents: 12_500, dueDate: "2026-12-10" };
    await service.setContractEnrollmentFee(setFee(contractId, { seen: null, fee }), NOW);
    const order = await tx.order.findFirstOrThrow({
      where: { contractId, kind: "ENROLLMENT_FEE" },
    });
    const { entryId, allocationId } = await pay(tx, {
      payerId,
      orderId: order.id,
      amountCents: 5000,
    });
    const removal = setFee(contractId, { seen: fee, fee: null });
    await assert.rejects(
      service.setContractEnrollmentFee(removal, NOW),
      /Cancele o recebimento antes de remover/,
    );
    await assert.rejects(
      service.setContractEnrollmentFee(
        setFee(contractId, { seen: fee, fee: { ...fee, amountCents: 4999 } }),
        NOW,
      ),
      /menor do que o já recebido/,
    );
    const raised = { amountCents: 13_000, dueDate: "2027-01-08" };
    const changed = await service.setContractEnrollmentFee(
      setFee(contractId, { seen: fee, fee: raised }),
      NOW,
    );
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
    const removed = await service.setContractEnrollmentFee({ ...removal, seen: raised }, NOW);
    assert.equal(removed.change, "REMOVED");
  });
});

const correction = (
  studentId: string,
  {
    order,
    seen,
    ...values
  }: { order: Order; seen?: object } & Record<string, string | number | object | null>,
): Parameters<FinanceModule["updateOrder"]>[0] =>
  financeUpdateOrderInputSchema.parse({
    orderId: order.id,
    kind: order.kind,
    beneficiaryStudentIds: [studentId],
    principalAmountCents: 9900,
    firstDueDate: "2025-11-17",
    seen: {
      kind: order.kind,
      beneficiaryStudentId: studentId,
      principalAmountCents: order.principalAmountCents,
      installmentCount: 1,
      firstDueDate: "2025-11-17",
      description: order.description,
      ...seen,
    },
    ...values,
  });

void it("corrects and removes a charge of every loose kind, with or without a contract", async () => {
  await scenario(async ({ tx, service, studentId, payerId, contractId }) => {
    const standalone = { payer: { mode: "existing", payerId } };
    for (const [kind, linked] of [
      ["OTHER", true],
      ["TUITION", true],
      ["ENROLLMENT_FEE", true],
      ["OTHER", false],
      ["TUITION", false],
      ["ENROLLMENT_FEE", false],
      ["MATERIAL", false],
    ] as const) {
      const { order, installments } = await service.createOrder(
        charge(studentId, {
          kind,
          principalAmountCents: 99_000,
          ...(linked ? { contractId, commandId: randomUUID() } : standalone),
        }),
      );
      const values = correction(studentId, {
        order,
        firstDueDate: "2025-12-31",
        description: "Segunda via",
      });
      const fixed = await service.updateOrder(values);
      assert.deepEqual(fixed.previous, {
        principalAmountCents: 99_000,
        installmentCount: 1,
        firstDueDate: "2025-11-17",
        description: kind === "OTHER" ? "Outra cobrança" : null,
      });
      assert.equal(fixed.order.payerId, payerId);
      assert.equal(fixed.order.description, "Segunda via");
      assert.deepEqual(
        fixed.installments.map((row) => [row.id, row.amountCents, day(row.dueDate)]),
        [[installments[0]!.id, 9900, "2025-12-31"]],
      );
      const repeated = await service.updateOrder(values);
      assert.equal(repeated.previous, null);
      const removal = { orderId: order.id, reason: "Lançada em dobro", commandId: randomUUID() };
      const removed = await service.cancelCharge(removal, NOW);
      assert.deepEqual(await service.cancelCharge(removal, NOW), removed);
      const stored = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
      assert.equal(stored.cancelledReason, "Lançada em dobro");
      await assert.rejects(
        service.updateOrder({ ...values, principalAmountCents: 1 }),
        /bloqueado/,
      );
    }
    const summary = await service.studentSummary({ studentId, now: NOW });
    assert.equal(summary.overdueCents, 10_001);
  });
});

void it("asks for the reversal before correcting or removing a paid charge", async () => {
  await scenario(async ({ tx, service, studentId, payerId, contractId }) => {
    const { order } = await service.createOrder(
      charge(studentId, { contractId, commandId: randomUUID(), principalAmountCents: 99_000 }),
    );
    const receipt = await pay(tx, { payerId, orderId: order.id, amountCents: 5000 });
    const fixed = correction(studentId, { order });
    const removal = { orderId: order.id, reason: "Valor errado", commandId: randomUUID() };
    await assert.rejects(service.updateOrder(fixed), /Cancele o recebimento/);
    await assert.rejects(service.cancelCharge(removal, NOW), /Cancele o recebimento/);
    await service.reversePayment(
      {
        commandId: randomUUID(),
        paymentEntryId: receipt.entryId,
        kind: "CANCELLATION",
        seenAvailableCents: 5000,
        allocations: [{ paymentAllocationId: receipt.allocationId, amountCents: 5000 }],
      },
      NOW,
    );
    await assert.rejects(
      service.updateOrder(correction(studentId, { order, installmentCount: 2 })),
      /recebimento cancelado ou devolvido/,
    );
    const corrected = await service.updateOrder(fixed);
    assert.equal(corrected.order.principalAmountCents, 9900);
    const removed = await service.cancelCharge(removal, NOW);
    assert.equal(removed.orderId, order.id);
  });
});

void it("keeps the contract's own charges out of the loose correction", async () => {
  await scenario(async ({ service, studentId, contractId, orderId }) => {
    const removal = { orderId, reason: "Valor errado", commandId: randomUUID() };
    await assert.rejects(service.cancelCharge(removal, NOW), /faz parte do contrato/);
    const { order } = await service.createOrder(
      charge(studentId, { contractId, commandId: randomUUID() }),
    );
    await assert.rejects(
      service.updateOrder(correction(studentId, { order: { ...order, id: orderId } })),
      /faz parte do contrato/,
    );
    await assert.rejects(
      service.updateOrder(correction(studentId, { order, kind: "TUITION" })),
      /mudar o tipo/,
    );
    const split = await service.updateOrder(
      correction(studentId, { order, installmentCount: 3, principalAmountCents: 10_000 }),
    );
    assert.deepEqual(
      split.installments.map((row) => row.amountCents),
      [3333, 3333, 3334],
    );
  });
});

const names = (
  rows: {
    kind: string;
    description?: string | null | undefined;
    chargeSource?: string | undefined;
  }[],
): string[] =>
  rows.map((row) => [row.kind, row.description ?? "-", row.chargeSource].join("|")).toSorted();

void it("names the charge and tells where it came from in the lists", async () => {
  await scenario(async ({ service, studentId, payerId, contractId }) => {
    const linked = (): Record<string, string> => ({ contractId, commandId: randomUUID() });
    await service.createOrder(charge(studentId, { ...linked(), description: "Prova extra" }));
    await service.createOrder(charge(studentId, { ...linked(), kind: "TUITION" }));
    await service.createOrder(charge(studentId, { payer: { mode: "existing", payerId } }));
    const inContract = ["OTHER|Prova extra|LINKED", "TUITION|-|CONTRACT", "TUITION|-|LINKED"];
    const summary = await service.studentSummary({ studentId, now: NOW });
    assert.deepEqual(names(summary.contracts[0]!.schedules), inContract);
    const listed = await service.installments(
      financeInstallmentsInputSchema.parse({ view: "all", studentId }),
      NOW,
    );
    const rows = listed.view === "all" ? listed.rows : [];
    assert.deepEqual(names(rows.map((row) => ({ ...row, kind: row.origin }))), [
      "OTHER|Outra cobrança|STANDALONE",
      ...inContract,
    ]);
  });
});

void it("charges a terminated contract without touching what the termination settled", async () => {
  await scenario(async ({ tx, service, studentId, contractId, installmentId }) => {
    const linked = (): Record<string, string> => ({ contractId, commandId: randomUUID() });
    const { order: earlier } = await service.createOrder(
      charge(studentId, { ...linked(), kind: "TUITION" }),
    );
    const { version } = await service.previewTermination(contractId, NOW);
    await service.confirmTermination(
      {
        contractId,
        commandId: randomUUID(),
        version,
        reason: "Mudança de cidade",
        feePct: 10,
        retainedChargesCents: 0,
        dueDate: "2026-12-30",
        enrollmentIds: [],
        acknowledged: true,
      },
      NOW,
    );
    const settled = {
      contract: await tx.contract.findUniqueOrThrow({ where: { id: contractId } }),
      waived: await tx.installment.findMany({
        where: { waivedAt: { not: null }, order: { contractId } },
        orderBy: { id: "asc" },
      }),
      settlement: await tx.order.findFirstOrThrow({
        where: { contractId: null, beneficiaries: { some: { studentId } } },
        include: { installments: true },
      }),
    };
    assert.ok(settled.waived.some((row) => row.id === installmentId));
    assert.equal(settled.waived.length, 2);

    const { order } = await service.createOrder(charge(studentId, linked()));
    await service.updateOrder(correction(studentId, { order, principalAmountCents: 5000 }));
    const fee = { amountCents: 12_500, dueDate: "2026-12-31" };
    const added = await service.setContractEnrollmentFee(
      setFee(contractId, { seen: null, fee }),
      NOW,
    );
    assert.equal(added.change, "ADDED");
    const removal = { reason: "Valor errado", commandId: randomUUID() };
    await assert.rejects(
      service.cancelCharge({ ...removal, orderId: earlier.id }, NOW),
      /acerto da rescisão/,
    );
    await assert.rejects(
      service.cancelCharge({ ...removal, orderId: settled.settlement.id }, NOW),
      /acerto de uma rescisão/,
    );

    assert.deepEqual(
      await tx.contract.findUniqueOrThrow({ where: { id: contractId } }),
      settled.contract,
    );
    assert.deepEqual(
      await tx.installment.findMany({
        where: { waivedAt: { not: null }, order: { contractId } },
        orderBy: { id: "asc" },
      }),
      settled.waived,
    );
    assert.deepEqual(
      await tx.order.findUniqueOrThrow({
        where: { id: settled.settlement.id },
        include: { installments: true },
      }),
      settled.settlement,
    );
  });
});

/** Commits the fixture, because concurrent requests need their own transactions. */
async function committed(
  work: (input: { caller: ReturnType<typeof createCaller> } & Fixture) => Promise<void>,
): Promise<void> {
  await ensureAdminUser();
  const fixture = await db.$transaction((tx) => restructureFixture(tx));
  const { contractId, studentId, payerId } = fixture;
  try {
    await work({ caller: createCaller({ db, staffUser: ADMIN, now: NOW }), ...fixture });
  } finally {
    const orders = await db.order.findMany({ where: { contractId }, select: { id: true } });
    const subjects = [contractId, ...orders.map((row) => row.id)];
    await db.activityEvent.deleteMany({ where: { subjectId: { in: subjects } } });
    await db.installmentAdjustment.deleteMany({
      where: { installment: { order: { contractId } } },
    });
    await db.installment.deleteMany({ where: { order: { contractId } } });
    await db.order.deleteMany({ where: { contractId } });
    await db.contract.delete({ where: { id: contractId } });
    await db.student.delete({ where: { id: studentId } });
    await db.payer.delete({ where: { id: payerId } });
  }
}

const three = <Result>(send: () => Promise<Result>): Promise<Result[]> =>
  Promise.all([send(), send(), send()]);

void it("answers three identical concurrent requests with one effect and one record", async () => {
  await committed(async ({ caller, studentId, contractId }) => {
    const values = charge(studentId, {
      contractId,
      commandId: randomUUID(),
      principalAmountCents: 99_000,
      description: "Segunda via",
    });
    const created = await three(() => caller.finance.createOrder(values));
    const { order } = created[0]!;
    assert.deepEqual(new Set(created.map((row) => row.order.id)), new Set([order.id]));
    assert.equal(await db.installment.count({ where: { orderId: order.id } }), 1);

    const fixed = correction(studentId, { order, installmentCount: 2 });
    const updated = await three(() => caller.finance.updateOrder(fixed));
    assert.equal(updated.filter((row) => row.previous !== null).length, 1);
    assert.equal(await db.installment.count({ where: { orderId: order.id } }), 2);

    const removal = { orderId: order.id, reason: "Lançada em dobro", commandId: randomUUID() };
    await three(() => caller.finance.cancelCharge(removal));

    const events = await db.activityEvent.findMany({
      where: { subjectId: order.id },
      select: { action: true, description: true },
    });
    const text = new Map(
      events.map((row) => [row.action, (row.description ?? "").replaceAll("\u00A0", " ")]),
    );
    assert.equal(events.length, 3);
    assert.equal(
      text.get("finance.createOrder"),
      "Tipo: outra. Valor: R$ 990,00. Vencimento: 17/11/2025. Descrição: Segunda via. Contrato: 01/01/2025 a 01/05/2025.",
    );
    assert.equal(
      text.get("finance.updateOrder"),
      "Antes: Valor: R$ 990,00. Vencimento: 17/11/2025. Descrição: Segunda via. Agora: Valor: R$ 99,00. 2 parcelas, primeiro vencimento: 17/11/2025. Descrição: Segunda via.",
    );
    assert.equal(text.get("finance.cancelCharge"), "Lançada em dobro");
  });
});

void it("records a fee change in the activity log and nothing when it stays the same", async () => {
  await committed(async ({ caller, contractId }) => {
    const input = setFee(contractId, {
      seen: null,
      fee: { amountCents: 12_500, dueDate: "2026-02-07" },
    });
    await caller.finance.setContractEnrollmentFee(input);
    await caller.finance.setContractEnrollmentFee(input);
    const events = await db.activityEvent.findMany({ where: { subjectId: contractId } });
    assert.equal(events.length, 1);
    assert.match(events[0]?.description ?? "", /125,00, vencimento em 07\/02\/2026/);
  });
});

void it("never drops a waiver or a discount saved while the charge was being corrected", async () => {
  await committed(async ({ caller, studentId, contractId }) => {
    const decisions = [
      (tx: TransactionClient, id: string) =>
        tx.installment.update({
          where: { id },
          data: { waivedAt: NOW, waivedReason: "Dispensada" },
        }),
      (tx: TransactionClient, installmentId: string) =>
        tx.installmentAdjustment.create({
          data: { installmentId, type: "DISCOUNT", amountCents: -100, reason: "Acordo" },
        }),
    ];
    for (const decide of decisions) {
      const { order, installments } = await caller.finance.createOrder(
        charge(studentId, { contractId, commandId: randomUUID() }),
      );
      const lineId = installments[0]!.id;
      let split: Promise<object> | undefined;
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Installment" WHERE id = ${lineId}::uuid FOR UPDATE`;
        await decide(tx, lineId);
        split = caller.finance.updateOrder(correction(studentId, { order, installmentCount: 2 }));
        split.catch(() => {});
        await new Promise((resolve) => globalThis.setTimeout(resolve, 400));
      });
      await assert.rejects(split!, /bloqueado/);
      const lines = await db.installment.findMany({ where: { orderId: order.id } });
      assert.deepEqual(
        lines.map((row) => row.id),
        [lineId],
      );
    }
  });
});

void it("gives installments back to a charge that was left with none", async () => {
  await scenario(async ({ tx, service, studentId, contractId }) => {
    const { order } = await service.createOrder(
      charge(studentId, { contractId, commandId: randomUUID(), kind: "TUITION" }),
    );
    await tx.installment.updateMany({ where: { orderId: order.id }, data: { deletedAt: NOW } });
    const fixed = await service.updateOrder(
      correction(studentId, { order, seen: { installmentCount: 0 }, firstDueDate: "2026-12-31" }),
    );
    assert.equal(fixed.previous?.installmentCount, 0);
    assert.deepEqual(
      fixed.installments.map((row) => [row.amountCents, day(row.dueDate)]),
      [[9900, "2026-12-31"]],
    );
  });
});

void it("renames a paid charge without a reversal", async () => {
  await scenario(async ({ tx, service, studentId, payerId, contractId }) => {
    const { order, installments } = await service.createOrder(
      charge(studentId, { contractId, commandId: randomUUID() }),
    );
    await pay(tx, { payerId, orderId: order.id, amountCents: 5000 });
    const renamed = await service.updateOrder(
      correction(studentId, { order, description: "Prova extra" }),
    );
    assert.equal(renamed.order.description, "Prova extra");
    assert.equal(renamed.previous?.description, "Outra cobrança");
    assert.deepEqual(renamed.installments, installments);
  });
});

void it("says someone else changed the charge instead of overwriting it", async () => {
  await scenario(async ({ service, studentId, contractId }) => {
    const { order } = await service.createOrder(
      charge(studentId, { contractId, commandId: randomUUID() }),
    );
    const mine = correction(studentId, { order, principalAmountCents: 5000 });
    await service.updateOrder(mine);
    // The same request again is a retry, not a conflict.
    const retried = await service.updateOrder(mine);
    assert.equal(retried.previous, null);
    await assert.rejects(
      service.updateOrder(correction(studentId, { order, description: "Outro nome" })),
      /Alguém alterou esta cobrança/,
    );
  });
});

void it("does not report a removed charge as created", async () => {
  await scenario(async ({ service, studentId, contractId }) => {
    const values = charge(studentId, { contractId, commandId: randomUUID() });
    const { order } = await service.createOrder(values);
    await service.cancelCharge(
      { orderId: order.id, reason: "Lançada em dobro", commandId: randomUUID() },
      NOW,
    );
    await assert.rejects(service.createOrder(values), /depois removida/);
  });
});

void it("does not lose the student another person chose for the charge", async () => {
  await scenario(async ({ tx, service, studentId, payerId }) => {
    const other = await tx.student.create({
      data: { fullName: "Aluno trocado", status: "ACTIVE" },
      select: { id: true },
    });
    const { order } = await service.createOrder(
      charge(studentId, { payer: { mode: "existing", payerId } }),
    );
    const moved = await service.updateOrder({
      ...correction(studentId, { order }),
      beneficiaryStudentIds: [other.id],
    });
    assert.deepEqual(
      moved.beneficiaries.map((row) => row.studentId),
      [other.id],
    );
    await assert.rejects(
      service.updateOrder(correction(studentId, { order, principalAmountCents: 5000 })),
      { code: "CONFLICT" },
    );
    const kept = await tx.orderBeneficiary.findMany({ where: { orderId: order.id } });
    assert.deepEqual(
      kept.map((row) => row.studentId),
      [other.id],
    );
  });
});

void it("records a repeated standalone charge and receipt once, and names the payer", async () => {
  await scenario(async ({ tx, service, studentId, payerId }) => {
    const { name } = await tx.payer.findUniqueOrThrow({ where: { id: payerId } });
    const values = charge(studentId, { payer: { mode: "existing", payerId } });
    const posted = await service.createOrder(values);
    assert.equal(posted.order.payerName, name);
    assert.deepEqual(await service.createOrder(values), posted);
    assert.equal(await tx.order.count({ where: { payerId } }), 1);

    const receipt = {
      commandId: randomUUID(),
      payerId,
      date: new Date("2026-12-20"),
      method: "PIX",
      amountCents: 3000,
      allocations: [{ installmentId: posted.installments[0]!.id, amountCents: 3000 }],
    };
    const paid = await service.registerPayment(receipt);
    const again = await service.registerPayment(receipt);
    assert.equal(again.paymentEntry.id, paid.paymentEntry.id);
    assert.equal(await tx.paymentEntry.count({ where: { payerId } }), 1);
  });
});
