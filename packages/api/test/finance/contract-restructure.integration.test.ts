import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import {
  contractMaterialFixture,
  TEST_MATERIAL_SETTINGS,
} from "../support/contract-material-fixture.js";
import { restructureFixture } from "../support/restructure-fixture.js";

const now = new Date("2026-01-30T12:00:00Z");
const reason = "Revisão solicitada pelo responsável";
const actorName = "Remanejamento";
void after(() => db.$disconnect());

async function scenario(
  work: (
    tx: TransactionClient,
    actor: { staffUserId: string; actorName: string; now: Date },
  ) => Promise<void>,
): Promise<void> {
  const sentinel = new Error("rollback");
  await assert.rejects(
    db.$transaction(
      async (tx) => {
        const actor = await tx.user.create({
          data: {
            id: randomUUID(),
            email: `${randomUUID()}@example.org`,
            name: actorName,
            role: "ADMIN",
            isEnabled: true,
          },
        });
        await work(tx, { staffUserId: actor.id, actorName, now });
        throw sentinel;
      },
      { timeout: 30_000 },
    ),
    (error) => error === sentinel,
  );
}

void test("removes the last open line, keeps it in the audit, and numbers the new schedule from one", async () => {
  await scenario(async (tx, actor) => {
    const service = finance(tx, actor.staffUserId);
    const { contractId, orderId, installmentId } = await restructureFixture(tx);
    const values: ContractRestructurePreview = {
      contractId,
      operations: [{ type: "REMOVE", installmentId }],
    };
    const preview = await service.previewContractRestructure({ ...actor, values });
    assert.equal(preview.orders[0]!.beforeCents, 10_001);
    assert.equal(preview.orders[0]!.afterCents, 0);
    const command = { ...values, version: preview.version, commandId: randomUUID(), reason };
    const result = await service.confirmContractRestructure({ ...actor, values: command });
    assert.deepEqual(
      await service.confirmContractRestructure({ ...actor, values: command }),
      result,
    );
    await assert.rejects(
      service.confirmContractRestructure({
        ...actor,
        values: { ...command, reason: "Outro motivo" },
      }),
      /outro remanejamento/,
    );
    const empty = await service.contractInstallments({ orderId, now });
    assert.deepEqual(empty.rows, []);
    const detail = await service.readContract(contractId, now);
    assert.equal(detail.installmentCount, 0);
    assert.equal(detail.principalAmountCents, 0);
    const audits = await tx.contractRestructure.findMany({ where: { contractId } });
    assert.equal(audits.length, 1);
    assert.equal(audits[0]!.reason, reason);
    assert.equal(audits[0]!.actorId, actor.staffUserId);
    const { undo: _undo, ...recorded } = audits[0]!.snapshot as { undo: object };
    assert.deepEqual(recorded, {
      ...preview,
      operations: values.operations,
      materialOrderIds: [],
      changes: "Parcela 1 removida: 10/02/2025, R$ 100,01",
    });
    const add: ContractRestructurePreview = {
      contractId,
      operations: [{ type: "ADD", orderId, dueDate: "2025-01-04", amountCents: 2000 }],
    };
    const next = await service.previewContractRestructure({ ...actor, values: add });
    await service.confirmContractRestructure({
      ...actor,
      values: { ...add, version: next.version, commandId: randomUUID(), reason },
    });
    const { rows } = await service.contractInstallments({ orderId, now });
    assert.deepEqual(
      rows.map((row) => [row.sequenceNumber, row.dueDate, row.expectedAmountCents]),
      [[1, "2025-01-04", 2000]],
    );
    // The removed row keeps its own number and identity, so the audit still points at it.
    const removed = await tx.installment.findFirstOrThrow({
      where: { id: installmentId, deletedAt: { not: null } },
    });
    assert.equal(removed.sequenceNumber, 1);
    assert.deepEqual(removed.deletedAt, now);
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    assert.equal(order.principalAmountCents, 2000);
    assert.equal(order.installmentCount, 1);
  });
});

void test("redistributes unpaid principal over arbitrary dates and warns about dates outside the term", async () => {
  await scenario(async (tx, actor) => {
    const service = finance(tx, actor.staffUserId);
    const { contractId, orderId, installmentId } = await restructureFixture(tx);
    const values: ContractRestructurePreview = {
      contractId,
      operations: [
        {
          type: "REDISTRIBUTE",
          installmentIds: [installmentId],
          schedule: [
            { dueDate: "2025-01-07" },
            { dueDate: "2025-03-21", amountCents: 1000 },
            { dueDate: "2025-05-31" },
          ],
        },
      ],
    };
    const outside = await service.previewContractRestructure({ ...actor, values });
    assert.deepEqual(
      outside.warnings.filter((row) => row.code === "OUTSIDE_TERM"),
      [{ code: "OUTSIDE_TERM", sequenceNumber: 3, dueDate: "2025-05-31" }],
    );
    values.extendEndsOn = "2025-05-31";
    const preview = await service.previewContractRestructure({ ...actor, values });
    assert.equal(preview.orders[0]!.afterCents, 10_001);
    assert.equal(preview.resultingEndsOn, "2025-05-31");
    await service.confirmContractRestructure({
      ...actor,
      values: { ...values, version: preview.version, commandId: randomUUID(), reason },
    });
    const rows = await tx.installment.findMany({
      where: { orderId, deletedAt: null },
      orderBy: { sequenceNumber: "asc" },
    });
    assert.deepEqual(
      rows.map((row) => [row.amountCents, row.sequenceNumber]),
      [
        [4500, 1],
        [1000, 2],
        [4501, 3],
      ],
    );
    const updated = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    assert.deepEqual(updated.endsOn, new Date("2025-05-31"));
    // 2025-01-01 to 2025-05-31 is nearest to five months; the fixture was agreed for four.
    assert.equal(updated.durationMonths, 5);
  });
});

void test("a changed due date invalidates confirmation and a partial receipt prevents removal or replacement", async () => {
  await scenario(async (tx, actor) => {
    const service = finance(tx, actor.staffUserId);
    const { contractId, installmentId, payerId } = await restructureFixture(tx);
    const values: ContractRestructurePreview = {
      contractId,
      operations: [{ type: "REMOVE", installmentId }],
    };
    const { version } = await service.previewContractRestructure({ ...actor, values });
    await tx.installment.update({
      where: { id: installmentId },
      data: { dueDate: new Date("2025-02-13") },
    });
    await assert.rejects(
      service.confirmContractRestructure({
        ...actor,
        values: { ...values, commandId: randomUUID(), version, reason },
      }),
      { code: "CONFLICT", message: /mudou enquanto você editava/ },
    );
    await tx.paymentEntry.create({
      data: {
        payerId,
        date: new Date("2025-02-13"),
        method: "PIX",
        amountCents: 1,
        allocations: { create: { installmentId, amountCents: 1 } },
      },
    });
    await assert.rejects(service.previewContractRestructure({ ...actor, values }), /com pagamento/);
    await assert.rejects(
      service.previewContractRestructure({
        ...actor,
        values: {
          contractId,
          operations: [
            {
              type: "REDISTRIBUTE",
              installmentIds: [installmentId],
              schedule: [{ dueDate: "2025-03-10" }],
            },
          ],
        },
      }),
      /com pagamento/,
    );
    assert.equal(await tx.contractRestructure.count({ where: { contractId } }), 0);
  });
});

void test("rejects repeated, unrelated, waived and cancelled sources", async () => {
  await scenario(async (tx, actor) => {
    const service = finance(tx, actor.staffUserId);
    const { contractId, installmentId, orderId } = await restructureFixture(tx);
    const unrelated = await restructureFixture(tx);
    const remove = { type: "REMOVE" as const, installmentId };
    const values = { contractId, operations: [remove] };
    await assert.rejects(
      service.previewContractRestructure({
        ...actor,
        values: { contractId, operations: [remove, remove] },
      }),
      /repetida/,
    );
    await assert.rejects(
      service.previewContractRestructure({
        ...actor,
        values: { ...values, contractId: unrelated.contractId },
      }),
      /deste contrato/,
    );
    await tx.installment.update({
      where: { id: installmentId },
      data: { waivedAt: now, waivedReason: reason },
    });
    await assert.rejects(service.previewContractRestructure({ ...actor, values }), /dispensada/);
    await tx.order.update({
      where: { id: orderId },
      data: { cancelledAt: now, cancelledReason: reason },
    });
    await assert.rejects(
      service.previewContractRestructure({ ...actor, values }),
      /deste contrato/,
    );
  });
});

void test("books a material schedule on the past contract at the previewed price", async () => {
  await scenario(async (tx, actor) => {
    const service = finance(tx, actor.staffUserId);
    const { contractId } = await restructureFixture(tx);
    const settings = {
      ...TEST_MATERIAL_SETTINGS,
      tuitionCeilingCents: 30_000,
      maximumDiscountPct: 20,
      punctualityDiscountPct: 0,
      interestRatePctMonthly: 0,
      cancellationFeePct: 20,
      materialPriceCents: 0,
    };
    await tx.financeSettings.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", ...settings },
      update: settings,
    });
    const book = await contractMaterialFixture(tx, "Restructure ");
    const values: ContractRestructurePreview = {
      contractId,
      operations: [
        {
          type: "ADD_MATERIAL",
          firstDueDate: "2025-02-10",
          material: {
            ...book,
            scholarshipAgreement: null,
            scholarshipPct: 0,
            schedule: [{ externalInstallments: 1 }],
          },
        },
      ],
    };
    const preview = await service.previewContractRestructure({ ...actor, values });
    assert.equal(preview.orders[0]!.afterCents, 100);
    assert.equal(preview.orders[0]!.materialName, "Test book");
    await service.confirmContractRestructure({
      ...actor,
      values: { ...values, version: preview.version, commandId: randomUUID(), reason },
    });
    const sale = await tx.order.findFirstOrThrow({
      where: { contractId, kind: "MATERIAL" },
      include: { installments: true },
    });
    assert.equal(sale.installments[0]!.amountCents, 100);
    assert.equal(
      await tx.contractBook.count({ where: { contractId, stageId: book.stageIds[0]! } }),
      1,
    );
  });
});

void test("audits historical term overrides without rewriting installments or the school reference", async () => {
  await scenario(async (tx, actor) => {
    const service = finance(tx, actor.staffUserId);
    const { contractId, installmentId } = await restructureFixture(tx);
    const defaults = await service.readSettings();
    const initial = await service.contractTerms(contractId);
    assert.equal(initial.fixedLateFeeCents, 0);
    const terms = {
      interestRatePctMonthly: 1,
      fixedLateFeeCents: 500,
      cancellationFeePct: 0,
      scholarshipPct: 25,
      scholarshipAgreement: "Bolsa por mérito",
      standardPunctualityDiscountPct: 5,
      tuitionCeilingCents: 15000,
      maximumDiscountPct: 25,
      baseMonthlyAmountCents: 12000,
    };
    const values: ContractRestructurePreview = {
      contractId,
      operations: [{ type: "SET_TERMS", scope: "UPCOMING", terms }],
    };
    const preview = await service.previewContractRestructure({ ...actor, values });
    assert.deepEqual(preview.terms.before, initial);
    const expected = { ...initial, ...terms, monthlyAmountCents: 9000, punctualityDiscountPct: 0 };
    assert.deepEqual(preview.terms.after, expected);
    assert.deepEqual(await service.contractTerms(contractId), initial);
    const commandId = randomUUID();
    await service.confirmContractRestructure({
      ...actor,
      values: { ...values, version: preview.version, commandId, reason },
    });
    assert.deepEqual(await service.contractTerms(contractId), expected);
    assert.deepEqual(await service.readSettings(), defaults);
    const audit = await tx.contractRestructure.findUniqueOrThrow({ where: { commandId } });
    const { undo: _undo, ...recorded } = audit.snapshot as { undo: object };
    assert.deepEqual(recorded, {
      ...preview,
      operations: values.operations,
      changes: [
        "Mensalidade antes da bolsa de R$ 100,01 para R$ 120,00",
        "Mensalidade de R$ 100,01 para R$ 90,00",
        "Bolsa de 0% para 25%",
        "Juros por mês de atraso de R$ 0,00 (0%) para R$ 0,90 (1%)",
        "Multa por atraso de R$ 0,00 para R$ 5,00",
        "Multa de desistência de 30% para 0%",
        "Teto da mensalidade de R$ 100,01 para R$ 150,00",
        "Desconto máximo de 20% para 25%",
        "Pontualidade padrão da escola de 0% para 5%",
        "Motivo da bolsa alterado",
      ].join("; "),
      materialOrderIds: [],
    });
    const original = await tx.installment.findUniqueOrThrow({ where: { id: installmentId } });
    assert.equal(original.amountCents, 10001);
    assert.equal(original.deletedAt, null);
    const restore = await service.previewContractRestructure({
      ...actor,
      values: {
        contractId,
        operations: [{ type: "SET_TERMS", scope: "UPCOMING", terms: { scholarshipPct: 0 } }],
      },
    });
    assert.equal(restore.terms.after.monthlyAmountCents, 12000);
    assert.equal(restore.terms.after.punctualityDiscountPct, 5);
    assert.equal(restore.terms.after.scholarshipAgreement, null);
  });
});

void test("requires a scholarship agreement and invalidates a stale terms preview", async () => {
  await scenario(async (tx, actor) => {
    const service = finance(tx, actor.staffUserId);
    const { contractId } = await restructureFixture(tx);
    await assert.rejects(
      service.previewContractRestructure({
        ...actor,
        values: {
          contractId,
          operations: [{ type: "SET_TERMS", scope: "UPCOMING", terms: { scholarshipPct: 50 } }],
        },
      }),
      /motivo da bolsa/,
    );
    const values: ContractRestructurePreview = {
      contractId,
      operations: [
        {
          type: "SET_TERMS",
          scope: "UPCOMING",
          terms: { monthlyAmountCents: 9500, punctualityDiscountPct: 2.5 },
        },
      ],
    };
    const { version } = await service.previewContractRestructure({ ...actor, values });
    await tx.contract.update({ where: { id: contractId }, data: { fixedLateFeeCents: 750 } });
    await assert.rejects(
      service.confirmContractRestructure({
        ...actor,
        values: { ...values, version, reason, commandId: randomUUID() },
      }),
      { code: "CONFLICT", message: /mudou enquanto você editava/ },
    );
    const actual = await service.contractTerms(contractId);
    assert.equal(actual.fixedLateFeeCents, 750);
    assert.equal(actual.monthlyAmountCents, 10001);
  });
});

void test("warns about a tuition of R$ 100 below the school's minimum and still saves it", async () => {
  await scenario(async (tx, actor) => {
    const service = finance(tx, actor.staffUserId);
    const { contractId } = await restructureFixture(tx);
    // R$ 200,00 with at most 20% off: the school's minimum is R$ 160,00.
    await tx.contract.update({
      where: { id: contractId },
      data: { tuitionCeilingCents: 20_000, maximumDiscountPct: 20 },
    });
    const values: ContractRestructurePreview = {
      contractId,
      operations: [{ type: "SET_TERMS", scope: "UPCOMING", terms: { monthlyAmountCents: 10_000 } }],
    };
    const preview = await service.previewContractRestructure({ ...actor, values });
    assert.deepEqual(preview.warnings, [
      { code: "BELOW_FLOOR", baseCents: 10_000, floorCents: 16_000 },
    ]);
    await service.confirmContractRestructure({
      ...actor,
      values: { ...values, version: preview.version, commandId: randomUUID(), reason },
    });
    const terms = await service.contractTerms(contractId);
    assert.equal(terms.monthlyAmountCents, 10_000);
    const allowed = await service.previewContractRestructure({
      ...actor,
      values: {
        contractId,
        operations: [
          { type: "SET_TERMS", scope: "UPCOMING", terms: { monthlyAmountCents: 16_000 } },
        ],
      },
    });
    assert.deepEqual(allowed.warnings, []);
  });
});
