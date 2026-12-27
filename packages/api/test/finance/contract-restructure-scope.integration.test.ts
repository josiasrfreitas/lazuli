import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import {
  giveBack,
  now,
  owed,
  receive,
  scenario,
  type Scene,
} from "../support/restructure-scenario.js";

const TODAY = "2026-01-30";
const RATE = { interestRatePctMonthly: 4 };
const lines: [string, number][] = [
  ["2025-12-31", 50_000],
  ["2026-01-30", 50_000],
  ["2026-02-28", 50_000],
];
const contract = {
  lines,
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};
void after(() => db.$disconnect());

async function lastEntry({ service, contractId }: Scene): Promise<string> {
  const [entry] = await service.contractRestructureHistory(contractId);
  assert.equal(entry!.undoBlockedBy, null);
  return entry!.id;
}
const kept = async ({ tx, ids }: Scene, index = 0): Promise<object | null> => {
  const row = await tx.installment.findUniqueOrThrow({ where: { id: ids[index]! } });
  return row.agreedTerms as object | null;
};

void test("from now on, overdue installments keep the old terms and today's do not", async () => {
  await scenario(contract, async (scene) => {
    const [overdue, dueToday, later] = scene.ids as [string, string, string];
    const { termsReach } = await scene.confirm([
      { type: "SET_TERMS", scope: "UPCOMING", terms: RATE },
    ]);
    assert.deepEqual(termsReach, {
      scope: "UPCOMING",
      keepingOldTerms: 1,
      overdue: { count: 0, beforeCents: 0, afterCents: 0 },
    });
    assert.deepEqual(await owed(scene, { id: overdue, on: TODAY }), {
      principal: 50_000,
      charges: 1_000,
    });
    // 30 days late at 4%.
    assert.equal((await owed(scene, { id: dueToday, on: "2026-03-01" })).charges, 2_000);
    assert.deepEqual([await kept(scene, 1), await kept(scene, 2)], [null, null]);
    assert.equal((await owed(scene, { id: later, on: TODAY })).charges, 0);
    await scene.undo(await lastEntry(scene));
    assert.equal(await kept(scene), null);
    assert.equal((await owed(scene, { id: dueToday, on: "2026-03-01" })).charges, 1_000);
  });
});

void test("for the whole contract, overdue installments change by the amount shown", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await scene.confirm([{ type: "SET_TERMS", scope: "UPCOMING", terms: RATE }]);
    // Extends the terms of today to the installment that had kept the old ones.
    const { termsReach } = await scene.confirm([{ type: "SET_TERMS", scope: "ALL", terms: RATE }]);
    assert.deepEqual(termsReach?.overdue, {
      count: 1,
      beforeCents: 51_000,
      afterCents: 52_000,
    });
    assert.equal(await kept(scene), null);
    assert.equal((await owed(scene, { id, on: TODAY })).charges, 2_000);
    await assert.rejects(
      scene.preview([{ type: "SET_TERMS", scope: "ALL", terms: RATE }]),
      /Altere ao menos uma condição/,
    );
    await scene.undo(await lastEntry(scene));
    assert.equal((await owed(scene, { id, on: TODAY })).charges, 1_000);
  });
});

void test("a settled installment stays settled and a refund reads its old terms", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    const payment = await receive(scene, { id, date: TODAY });
    assert.equal(payment.amountCents, 51_000);
    await scene.confirm([{ type: "SET_TERMS", scope: "ALL", terms: RATE }]);
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 0, charges: 0 });
    await giveBack(scene, payment);
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 50_000, charges: 1_000 });
  });
});

void test("an installment settled under terms undone later does not open again", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { interestRatePctMonthly: null } },
    ]);
    const payment = await receive(scene, { id, date: TODAY });
    assert.equal(payment.amountCents, 50_000);
    await scene.undo(await lastEntry(scene));
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 0, charges: 0 });
  });
});

void test("interest already posted by a part payment follows the scope and the undo", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await receive(scene, { id, date: TODAY, cents: 21_000 });
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 30_000, charges: 0 });
    const { termsReach } = await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { interestRatePctMonthly: 1 } },
    ]);
    const { beforeCents, afterCents } = termsReach!.overdue;
    const after = await owed(scene, { id, on: TODAY });
    assert.deepEqual([beforeCents, afterCents], [30_000, after.principal + after.charges]);
    await scene.undo(await lastEntry(scene));
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 30_000, charges: 0 });
  });
});

void test("one submission moves, adds, removes and changes terms, and undoes as one", async () => {
  await scenario(contract, async (scene) => {
    const [overdue, dueToday, later] = scene.ids as [string, string, string];
    const before = await scene.schedule();
    const { orders, terms, resultingEndsOn } = await scene.confirm(
      [
        { type: "MOVE", installmentId: overdue, dueDate: "2026-01-20" },
        { type: "MOVE", installmentId: dueToday, amountCents: 40_000 },
        { type: "REMOVE", installmentId: later },
        { type: "ADD", orderId: scene.orderId, dueDate: "2026-03-30", amountCents: 45_000 },
        { type: "SET_TERMS", scope: "ALL", terms: RATE },
      ],
      "2027-01-31",
    );
    const [order] = orders;
    assert.deepEqual([order!.beforeCents, order!.afterCents], [150_000, 135_000]);
    assert.equal(terms.after.interestRatePctMonthly, 4);
    assert.equal(resultingEndsOn, "2027-01-31");
    // 10 days at 4% a month: the preview already uses the new rate on the moved installment.
    const moved = order!.moved.find((row) => row.installmentId === overdue)!;
    assert.deepEqual([moved.chargesCents, moved.resultingChargesCents], [1_000, 667]);
    assert.deepEqual(await owed(scene, { id: overdue, on: TODAY }), {
      principal: 50_000,
      charges: moved.resultingChargesCents,
    });
    await scene.undo(await lastEntry(scene));
    assert.deepEqual(await scene.schedule(), before);
    assert.deepEqual(await owed(scene, { id: overdue, on: TODAY }), {
      principal: 50_000,
      charges: 1_000,
    });
  });
});

void test("an overdue installment moved ahead in the same change takes the new terms", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    const { termsReach } = await scene.confirm([
      { type: "MOVE", installmentId: id, dueDate: "2026-02-01" },
      { type: "SET_TERMS", scope: "UPCOMING", terms: RATE },
    ]);
    assert.equal(termsReach?.keepingOldTerms, 0);
    assert.equal(await kept(scene), null);
    assert.equal((await owed(scene, { id, on: "2026-03-03" })).charges, 2_000);
  });
});

void test("empty, no terms, zero and kept terms read the same in lists and receipts", async () => {
  const later: [string, number][] = [
    ["2026-02-10", 33_333],
    ["2026-02-11", 10_001],
    ["2026-02-12", 45_055],
    ["2026-02-13", 7_777],
  ];
  await scenario({ ...contract, lines: later, discountPct: 7.35 }, async (scene) => {
    const { tx, service, contractId } = scene;
    const base = { interestRatePctMonthly: 2, fixedLateFeeCents: 0 };
    const stored = [undefined, null, 0, 12.5];
    for (const [index, punctualityDiscountPct] of stored.entries())
      if (punctualityDiscountPct !== undefined)
        await tx.installment.update({
          where: { id: scene.ids[index]! },
          data: { agreedTerms: { ...base, punctualityDiscountPct } },
        });
    const list = await service.installments(
      { contractId, view: "all", page: 1, pageSize: 25 },
      now,
    );
    assert.ok("rows" in list);
    const { rows } = list;
    for (const [index, id] of scene.ids.entries()) {
      const row = rows.find((line) => line.installmentId === id)!;
      const { amountCents } = await receive(scene, { id, date: TODAY });
      assert.equal(row.onTimeAmountCents ?? row.expectedAmountCents, amountCents, `linha ${index}`);
    }
  });
});

void test("other content in the column fails instead of reading as zero", async () => {
  for (const agreedTerms of [{ interestRatePctMonthly: 2 }, "zero"])
    await scenario(contract, async (scene) => {
      await scene.tx.installment.update({ where: { id: scene.ids[2]! }, data: { agreedTerms } });
      await assert.rejects(owed(scene, { id: scene.ids[2]!, on: TODAY }));
    });
});

void test("the list also refuses other content in the column", async () => {
  await scenario(contract, async (scene) => {
    const { tx, service, contractId, ids } = scene;
    await tx.installment.update({
      where: { id: ids[2]! },
      data: { agreedTerms: { interestRatePctMonthly: 2 } },
    });
    await tx.$executeRaw`SAVEPOINT listing`;
    await assert.rejects(
      service.installments({ contractId, view: "all", page: 1, pageSize: 25 }, now),
    );
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT listing`;
  });
});

void test("an installment added later follows the contract", async () => {
  await scenario(contract, async (scene) => {
    await scene.confirm([{ type: "SET_TERMS", scope: "UPCOMING", terms: RATE }]);
    const added = await scene.confirm([
      { type: "ADD", orderId: scene.orderId, dueDate: "2026-04-30", amountCents: 50_000 },
    ]);
    assert.equal(added.orders[0]!.added.length, 1);
    const row = await scene.tx.installment.findFirstOrThrow({
      where: { orderId: scene.orderId, dueDate: new Date("2026-04-30") },
    });
    assert.equal(row.agreedTerms, null);
  });
});
