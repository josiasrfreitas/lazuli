import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import { owed, receive, scenario } from "../support/restructure-scenario.js";

/** R$ 500,00 due 31/12/2025, 2% a month: R$ 10,00 of interest on 30/01/2026. */
const overdue = {
  lines: [["2025-12-31", 50_000]] as [string, number][],
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};
const TODAY = "2026-01-30";
void after(() => db.$disconnect());

void test("interest left without a term asks only the gross amount, until the undo", async () => {
  await scenario(overdue, async (scene) => {
    const { service, contractId } = scene;
    const id = scene.ids[0]!;
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 50_000, charges: 1_000 });
    await scene.confirm([{ type: "SET_TERMS", terms: { interestRatePctMonthly: null } }]);
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 50_000, charges: 0 });
    const cleared = await service.contractTerms(contractId);
    assert.deepEqual([cleared.interestRatePctMonthly, cleared.punctualityDiscountPct], [null, 10]);
    const [entry] = await service.contractRestructureHistory(contractId);
    await scene.undo(entry!.id);
    assert.equal((await service.contractTerms(contractId)).interestRatePctMonthly, 2);
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 50_000, charges: 1_000 });
  });
});

void test("punctuality left without a term gives no discount and does not come back by itself", async () => {
  await scenario({ ...overdue, lines: [["2026-02-10", 50_000]] }, async (scene) => {
    const { service, contractId } = scene;
    await scene.tx.contract.update({
      where: { id: contractId },
      data: { standardPunctualityDiscountPct: 10 },
    });
    await scene.confirm([{ type: "SET_TERMS", terms: { punctualityDiscountPct: null } }]);
    const cleared = await service.contractTerms(contractId);
    assert.deepEqual(
      [cleared.punctualityDiscountPct, cleared.standardPunctualityDiscountPct],
      [null, null],
    );
    const paid = await receive(scene, { id: scene.ids[0]!, date: TODAY });
    assert.equal(paid.amountCents, 50_000);
  });
});

void test("zero and no term are different and one can replace the other", async () => {
  await scenario({ ...overdue, interestPct: 0 }, async (scene) => {
    const { service, contractId } = scene;
    await scene.confirm([{ type: "SET_TERMS", terms: { interestRatePctMonthly: null } }]);
    assert.equal((await service.contractTerms(contractId)).interestRatePctMonthly, null);
    await scene.confirm([{ type: "SET_TERMS", terms: { interestRatePctMonthly: 0 } }]);
    assert.equal((await service.contractTerms(contractId)).interestRatePctMonthly, 0);
  });
});
