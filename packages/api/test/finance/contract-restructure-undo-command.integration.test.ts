import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import { contractRestructureUndoSchema, type ContractRestructureUndo } from "@lazuli/validators";
import { finance, type FinanceModule } from "../../src/finance/index.js";
import { sentWhileOpen } from "../support/command-race.js";
import { ADMIN } from "../support/finance-test-support.js";
import { cleanPaymentLedger, type Item } from "../support/payment-ledger.js";
import { paymentFixture } from "../support/payment-operation.js";

const PREFIX = "Restructure undo command ";
const NOW = new Date("2026-01-10T12:00:00Z");
const actor = { staffUserId: ADMIN.id, actorName: ADMIN.name, now: NOW };
type Result = Awaited<ReturnType<FinanceModule["undoContractRestructure"]>>;

void after(async () => {
  await cleanPaymentLedger(PREFIX);
  await db.$disconnect();
});

const undoWith =
  (values: ContractRestructureUndo) =>
  (tx: TransactionClient): Promise<Result> =>
    finance(tx, ADMIN.id).undoContractRestructure({
      values,
      actorName: ADMIN.name,
      now: NOW,
    });

/** One installment due 31/01/2026, moved to 15/03/2026, and the request that puts it back. */
async function moved(): Promise<{
  item: Item;
  values: ContractRestructureUndo;
  moveCommandId: string;
}> {
  const item = await paymentFixture(PREFIX);
  const { contractId, installmentId } = item;
  const request = {
    contractId,
    operations: [
      { type: "MOVE" as const, installmentId, dueDate: "2026-03-15", amountCents: 90_000 },
    ],
  };
  const moveCommandId = randomUUID();
  const { restructureId } = await db.$transaction(async (tx) => {
    const service = finance(tx, ADMIN.id);
    const { version } = await service.previewContractRestructure({ ...actor, values: request });
    return service.confirmContractRestructure({
      ...actor,
      values: { ...request, version, commandId: moveCommandId, reason: "Vencimento combinado" },
    });
  });
  return {
    item,
    values: { contractId, restructureId, commandId: randomUUID(), reason: "Engano" },
    moveCommandId,
  };
}

/** The installment as it stands and how many records the history of the contract has. */
async function standing({ contractId, installmentId }: Item): Promise<[string, number, number]> {
  const row = await db.installment.findUniqueOrThrow({ where: { id: installmentId } });
  const records = await db.contractRestructure.count({ where: { contractId } });
  return [row.dueDate.toISOString().slice(0, "2026-01-31".length), row.amountCents, records];
}
const MOVED: [string, number, number] = ["2026-03-15", 90_000, 1];
const UNDONE: [string, number, number] = ["2026-01-31", 100_000, 2];
const REUSED = {
  code: "BAD_REQUEST",
  message: "Esta confirmação já foi usada para outra alteração.",
};

void describe("the undo of a restructure", () => {
  void it("still recognizes a record saved with the fingerprint of today", async () => {
    const { contractId } = await paymentFixture(PREFIX);
    const values = contractRestructureUndoSchema.parse({
      reason: "Exceção acordada",
      commandId: "55555555-5555-4555-8555-555555555555",
      restructureId: "22222222-2222-4222-8222-222222222222",
      contractId: "11111111-1111-4111-8111-111111111111",
    });
    const { id } = await db.contractRestructure.create({
      data: {
        commandId: values.commandId,
        // SHA-256 of {"contractId":…,"restructureId":…,"commandId":…,"reason":"Exceção acordada"},
        // computed outside the code.
        fingerprint: "aaf45219c728ff9bb053eec7b7fb8e10f453daa57389127e723816c95580388f",
        contractId,
        actorId: ADMIN.id,
        actorName: ADMIN.name,
        effectiveDate: NOW,
        reason: "Exceção acordada",
        snapshot: {},
      },
    });
    assert.deepEqual(await db.$transaction(undoWith(values)), {
      contractId: values.contractId,
      restructureId: id,
    });
  });

  void it("repeats its first answer, though the change is already undone and edited again", async () => {
    const { item, values } = await moved();
    const first = await db.$transaction(undoWith(values));
    await db.installment.update({
      where: { id: item.installmentId },
      data: { amountCents: 70_000 },
    });
    assert.deepEqual(await db.$transaction(undoWith(values)), first);
    assert.deepEqual(await standing(item), ["2026-01-31", 70_000, 2]);
  });

  void it("refuses an identity used with other data, or by the restructure itself", async () => {
    const { item, values, moveCommandId } = await moved();
    await assert.rejects(
      db.$transaction(undoWith({ ...values, commandId: moveCommandId })),
      REUSED,
    );
    assert.deepEqual(await standing(item), MOVED);
    await db.$transaction(undoWith(values));
    await assert.rejects(db.$transaction(undoWith({ ...values, reason: "Outro motivo" })), REUSED);
    assert.deepEqual(await standing(item), UNDONE);
  });

  void it("answers a second one, sent before the first commits, with the same result", async () => {
    const { item, values } = await moved();
    const { first, second } = await sentWhileOpen(undoWith(values), undoWith(values));
    assert.deepEqual(second, { status: "fulfilled", value: first });
    assert.deepEqual(await standing(item), UNDONE);
  });

  void it("refuses what changed since, and writes nothing", async () => {
    const { item, values } = await moved();
    await db.installment.update({
      where: { id: item.installmentId },
      data: { amountCents: 70_000 },
    });
    await assert.rejects(db.$transaction(undoWith(values)), {
      code: "CONFLICT",
      message: "Parcela 1 mudou depois desta alteração. Faça um novo remanejamento.",
    });
    assert.deepEqual(await standing(item), ["2026-03-15", 70_000, 1]);
  });

  void it("leaves nothing behind when the transaction fails, and the identity can be used again", async () => {
    const { item, values } = await moved();
    const failure = new Error("the activity log failed");
    await assert.rejects(
      db.$transaction(async (tx) => {
        await undoWith(values)(tx);
        throw failure;
      }),
      (error) => error === failure,
    );
    assert.deepEqual(await standing(item), MOVED);
    await db.$transaction(undoWith(values));
    assert.deepEqual(await standing(item), UNDONE);
  });
});
