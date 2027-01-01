import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import {
  contractRenegotiationConfirmSchema,
  type ContractRenegotiationConfirm,
} from "@lazuli/validators";
import { finance, type FinanceModule } from "../../src/finance/index.js";
import { sentWhileOpen } from "../support/command-race.js";
import { ADMIN } from "../support/finance-test-support.js";
import { cleanPaymentLedger, type Item } from "../support/payment-ledger.js";
import { PAYMENT_NOW, paymentFixture } from "../support/payment-operation.js";

const PREFIX = "Renegotiation command ";
type Result = Awaited<ReturnType<FinanceModule["confirmRenegotiation"]>>;

void after(async () => {
  const contract = { payer: { name: { startsWith: PREFIX } } };
  await db.installmentAdjustment.deleteMany({ where: { installment: { order: { contract } } } });
  await db.contractRenegotiation.deleteMany({ where: { contract } });
  await cleanPaymentLedger(PREFIX);
  await db.$disconnect();
});

const confirmAs =
  (values: ContractRenegotiationConfirm, staffUserId = ADMIN.id) =>
  (tx: TransactionClient): Promise<Result> =>
    finance(tx, staffUserId).confirmRenegotiation(values, {
      actorName: ADMIN.name,
      now: PAYMENT_NOW,
    });

/** R$ 1.000,00 in one installment, late and with interest running, brought down to R$ 400,00. */
async function reviewed(): Promise<{ item: Item; values: ContractRenegotiationConfirm }> {
  const item = await paymentFixture(PREFIX);
  const request = {
    contractId: item.contractId,
    installmentIds: [item.installmentId],
    newAmountCents: 40_000,
  };
  const { version } = await finance(db, ADMIN.id).previewRenegotiation(request, PAYMENT_NOW);
  return {
    item,
    values: {
      ...request,
      commandId: randomUUID(),
      version,
      reason: "Redução combinada",
      acknowledged: true,
    },
  };
}

/** Everything the command writes. */
async function written({ contractId, installmentId }: Item): Promise<string[]> {
  const agreements = await db.contractRenegotiation.count({ where: { contractId } });
  const adjustments = await db.installmentAdjustment.findMany({
    where: { installmentId, deletedAt: null },
    orderBy: { type: "asc" },
    select: { type: true },
  });
  return [`${agreements} agreement(s)`, ...adjustments.map(({ type }) => type).toSorted()];
}
const ONCE = ["1 agreement(s)", "DISCOUNT", "INTEREST"];

void describe("the confirmation of a renegotiation", () => {
  void it("still recognizes a record saved with the fingerprint of today", async () => {
    const { contractId } = await paymentFixture(PREFIX);
    const values = contractRenegotiationConfirmSchema.parse({
      acknowledged: true,
      reason: " Exceção acordada ",
      version: "prévia-1",
      commandId: "44444444-4444-4444-8444-444444444444",
      newAmountCents: 10_000,
      installmentIds: [
        "22222222-2222-4222-8222-222222222222",
        "33333333-3333-4333-8333-333333333333",
      ],
      contractId: "11111111-1111-4111-8111-111111111111",
    });
    await db.contractRenegotiation.create({
      data: {
        commandId: values.commandId,
        // SHA-256 of {"contractId":…,"installmentIds":[…],"newAmountCents":…,"commandId":…,
        // "version":…,"reason":"Exceção acordada","acknowledged":true}, computed outside the code.
        fingerprint: "fd5b9e6e82f61587e1ee9cbc16ca29c7acd3a72b59eb01183e852b893dd0b1a7",
        contractId,
        actorId: ADMIN.id,
        actorName: ADMIN.name,
        effectiveDate: new Date("2026-09-30T00:00:00Z"),
        newAmountCents: 10_000,
        reductionCents: 50_000,
        installmentCount: 2,
        reason: values.reason,
        snapshot: {},
      },
    });
    assert.deepEqual(await db.$transaction(confirmAs(values)), {
      contractId,
      reductionCents: 50_000,
      count: 2,
    });
  });

  void it("repeats its first answer after the installment has changed", async () => {
    const { item, values } = await reviewed();
    const first = await db.$transaction(confirmAs(values));
    assert.deepEqual(first, { contractId: item.contractId, reductionCents: 60_000, count: 1 });
    await db.installment.update({
      where: { id: item.installmentId },
      data: { dueDate: new Date("2026-08-31T00:00:00Z") },
    });
    assert.deepEqual(await db.$transaction(confirmAs(values)), first);
    assert.deepEqual(await written(item), ONCE);
  });

  void it("refuses the same identity with other data", async () => {
    const { item, values } = await reviewed();
    await db.$transaction(confirmAs(values));
    await assert.rejects(
      db.$transaction(confirmAs({ ...values, reason: "Outro motivo combinado" })),
      {
        code: "BAD_REQUEST",
        message: "Esta confirmação já foi usada para outra renegociação.",
      },
    );
    assert.deepEqual(await written(item), ONCE);
  });

  void it("answers a second one, sent before the first commits, with the same result", async () => {
    const { item, values } = await reviewed();
    const { first, second } = await sentWhileOpen(confirmAs(values), confirmAs(values));
    assert.deepEqual(second, { status: "fulfilled", value: first });
    assert.deepEqual(await written(item), ONCE);
  });

  void it("refuses a review the installments no longer match, and writes nothing", async () => {
    const { item, values } = await reviewed();
    await db.installment.update({
      where: { id: item.installmentId },
      data: { dueDate: new Date("2026-08-31T00:00:00Z") },
    });
    await assert.rejects(db.$transaction(confirmAs(values)), {
      code: "BAD_REQUEST",
      message: "As parcelas mudaram. Atualize a prévia antes de confirmar.",
    });
    assert.deepEqual(await written(item), ["0 agreement(s)"]);
  });

  void it("leaves nothing behind when it fails halfway, and the identity can be used again", async () => {
    const { item, values } = await reviewed();
    // The agreement accepts any author; the entries it makes next do not.
    await assert.rejects(db.$transaction(confirmAs(values, randomUUID())), { code: "P2003" });
    assert.deepEqual(await written(item), ["0 agreement(s)"]);
    await db.$transaction(confirmAs(values));
    assert.deepEqual(await written(item), ONCE);
  });
});
