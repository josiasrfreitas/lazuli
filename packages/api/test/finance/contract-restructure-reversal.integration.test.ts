import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import { giveBack, owed, receive, scenario } from "../support/restructure-scenario.js";

/** R$ 500,00 due 31/12/2025, 2% a month: R$ 10,00 of interest on 30/01/2026. */
const overdue = {
  lines: [["2025-12-31", 50_000]] as [string, number][],
  interestPct: 2,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};
const NOTHING = { principal: 0, charges: 0 };
const TODAY = "2026-01-30";
void after(() => db.$disconnect());

void test("R$ 510 paid, moved to 10/02 and cancelled leave R$ 450 to pay on time", async () => {
  await scenario({ ...overdue, discountPct: 10 }, async (scene) => {
    const id = scene.ids[0]!;
    const paid = await receive(scene, { id, date: TODAY });
    assert.equal(paid.amountCents, 51_000);
    await scene.edit({ type: "MOVE", installmentId: id, dueDate: "2026-02-10" });
    assert.deepEqual(await owed(scene, { id, on: TODAY }), NOTHING);
    await giveBack(scene, paid);
    const again = await receive(scene, { id, date: TODAY });
    assert.equal(again.amountCents, 45_000);
    assert.deepEqual(await owed(scene, { id, on: "2026-03-31" }), NOTHING);
  });
});

void test("two payments entered out of order and cancelled do not block the undo", async () => {
  await scenario(overdue, async (scene) => {
    const id = scene.ids[0]!;
    const moved = await scene.edit({ type: "MOVE", installmentId: id, dueDate: "2026-01-05" });
    const later = await receive(scene, { id, date: "2026-01-25", cents: 20_000 });
    const earlier = await receive(scene, { id, date: "2026-01-15", cents: 10_000 });
    const blocked = await scene.service.contractRestructureHistory(scene.contractId);
    assert.match(blocked[0]!.undoBlockedBy ?? "", /recebeu pagamento/);
    await giveBack(scene, later);
    await giveBack(scene, earlier);
    await scene.undo(moved);
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 50_000, charges: 1_000 });
  });
});

void test("an entry without a known origin blocks the undo and is left as it is", async () => {
  await scenario(overdue, async (scene) => {
    const { tx, service, contractId } = scene;
    const id = scene.ids[0]!;
    await scene.edit({ type: "MOVE", installmentId: id, dueDate: "2026-01-05" });
    const paid = await receive(scene, { id, date: TODAY, cents: 20_000 });
    await tx.installmentAdjustment.updateMany({
      where: { installmentId: id, role: "RECEIPT_INTEREST" },
      data: { role: null, paymentAllocationId: null },
    });
    await giveBack(scene, paid);
    const [entry] = await service.contractRestructureHistory(contractId);
    assert.match(entry!.undoBlockedBy ?? "", /encargo, desconto ou redução/);
    const kept = await tx.installmentAdjustment.findMany({
      where: { installmentId: id, reason: "Juros contratuais" },
    });
    assert.equal(kept.length, 1);
  });
});

void test("R$ 450 paid before the new due date earn the 10% discount, until the undo", async () => {
  await scenario({ ...overdue, discountPct: 10 }, async (scene) => {
    const { tx } = scene;
    const id = scene.ids[0]!;
    await receive(scene, { id, date: TODAY, cents: 45_000 });
    const late = await owed(scene, { id, on: TODAY });
    assert.equal(late.principal + late.charges, 6_000);
    const operation = { type: "MOVE", installmentId: id, dueDate: "2026-02-10" } as const;
    const { orders } = await scene.preview([operation]);
    const [move] = orders[0]!.moved;
    assert.deepEqual([move!.resultingAmountCents, move!.resultingChargesCents], [0, 0]);
    const moved = await scene.edit(operation);
    assert.deepEqual(await owed(scene, { id, on: "2026-03-31" }), NOTHING);
    const receipt = await tx.paymentAllocation.findFirstOrThrow({ where: { installmentId: id } });
    const discount = await tx.installmentAdjustment.findFirstOrThrow({
      where: { installmentId: id, role: "RECEIPT_PUNCTUALITY" },
    });
    assert.deepEqual([discount.amountCents, discount.paymentAllocationId], [-5_000, receipt.id]);
    await scene.undo(moved);
    assert.deepEqual(await owed(scene, { id, on: TODAY }), late);
  });
});

void test("charges forgiven on a receipt stay forgiven when the due date goes back", async () => {
  await scenario({ ...overdue, lines: [["2026-01-20", 50_000]] }, async (scene) => {
    const id = scene.ids[0]!;
    await receive(scene, { id, date: TODAY, cents: 49_800, charges: { forgiveCharges: true } });
    await scene.edit({ type: "MOVE", installmentId: id, dueDate: "2025-12-31" });
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 200, charges: 0 });
  });
});

void test("a discount recorded before receipts were linked is not taken as a lower price", async () => {
  await scenario(
    { ...overdue, lines: [["2026-02-10", 50_000]], discountPct: 10 },
    async (scene) => {
      const id = scene.ids[0]!;
      await receive(scene, { id, date: TODAY });
      await scene.tx.installmentAdjustment.updateMany({
        where: { installmentId: id, role: "RECEIPT_PUNCTUALITY" },
        data: { role: null, paymentAllocationId: null },
      });
      const operation = { type: "MOVE", installmentId: id, dueDate: "2026-02-20" } as const;
      const { orders } = await scene.preview([operation]);
      const [move] = orders[0]!.moved;
      assert.deepEqual([move!.nominalChangeCents, move!.resultingAmountCents], [0, 0]);
      await scene.edit(operation);
      const discounts = await scene.tx.installmentAdjustment.findMany({
        where: { installmentId: id, type: "DISCOUNT", deletedAt: null },
      });
      assert.deepEqual(
        discounts.map((row) => row.amountCents),
        [-5_000],
      );
    },
  );
});
