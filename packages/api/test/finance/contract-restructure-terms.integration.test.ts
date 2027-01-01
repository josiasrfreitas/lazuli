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
    await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { interestRatePctMonthly: null } },
    ]);
    assert.deepEqual(await owed(scene, { id, on: TODAY }), { principal: 50_000, charges: 0 });
    const cleared = await service.contractTerms(contractId);
    assert.deepEqual([cleared.interestRatePctMonthly, cleared.punctualityDiscountPct], [null, 10]);
    const [entry] = await service.contractRestructureHistory(contractId);
    await scene.undo(entry!.id);
    const restored = await service.contractTerms(contractId);
    assert.equal(restored.interestRatePctMonthly, 2);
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
    await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { punctualityDiscountPct: null } },
    ]);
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
    await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { interestRatePctMonthly: null } },
    ]);
    const cleared = await service.contractTerms(contractId);
    assert.equal(cleared.interestRatePctMonthly, null);
    await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { interestRatePctMonthly: 0 } },
    ]);
    const zero = await service.contractTerms(contractId);
    assert.equal(zero.interestRatePctMonthly, 0);
  });
});

void test("a shorter term says what is still charged after it, then saves and undoes", async () => {
  const lines: [string, number][] = [
    ["2026-05-10", 50_000],
    ["2026-07-10", 50_000],
    ["2026-08-10", 50_000],
  ];
  await scenario({ lines, term: ["2026-01-01", "2026-12-31"] }, async (scene) => {
    const { tx, service, contractId } = scene;
    const stored = async (): Promise<[Date | null, number | null]> => {
      const row = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      return [row.endsOn, row.durationMonths];
    };
    const { warnings } = await scene.confirm([], "2026-06-30");
    assert.deepEqual(warnings, [
      {
        code: "TERM_SHORTENED",
        endsOn: "2026-12-31",
        resultingEndsOn: "2026-06-30",
        laterInstallments: 2,
      },
    ]);
    assert.deepEqual(await stored(), [new Date("2026-06-30"), 6]);
    const schedule = await scene.schedule();
    assert.equal(schedule.length, 3);
    const [entry] = await service.contractRestructureHistory(contractId);
    await scene.undo(entry!.id);
    assert.deepEqual(await stored(), [new Date("2026-12-31"), 12]);
    await assert.rejects(
      scene.preview([], "2025-12-31"),
      /depois do início do contrato, 01\/01\/2026/,
    );
  });
});

void test("a term may enter a renewal that already exists, with a notice, and be undone", async () => {
  await scenario(
    { lines: [["2026-05-10", 50_000]], term: ["2026-01-01", "2026-06-30"] },
    async (scene) => {
      const { tx, service, contractId } = scene;
      const { studentId, payerId } = await tx.contract.findUniqueOrThrow({
        where: { id: contractId },
      });
      await tx.contract.create({
        data: { studentId, payerId, renewedFromId: contractId, startsOn: new Date("2026-07-01") },
      });
      const { warnings } = await scene.confirm([], "2026-08-31");
      assert.deepEqual(warnings, [
        {
          code: "RENEWAL_OVERLAP",
          renewalStartsOn: "2026-07-01",
          resultingEndsOn: "2026-08-31",
        },
      ]);
      const [entry] = await service.contractRestructureHistory(contractId);
      assert.equal(entry!.undoBlockedBy, null);
      await scene.undo(entry!.id);
      const { endsOn } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      assert.deepEqual(endsOn, new Date("2026-06-30"));
    },
  );
});

void test("changing the base tuition to the exact floor does not warn", async () => {
  await scenario({ lines: [["2026-02-10", 235_000]] }, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: {
        monthlyAmountCents: 235_000,
        baseMonthlyAmountCents: 235_000,
        tuitionCeilingCents: 235_000,
        maximumDiscountPct: 8.04,
      },
    });
    const preview = (baseMonthlyAmountCents: number): ReturnType<typeof scene.preview> =>
      scene.preview([{ type: "SET_TERMS", scope: "UPCOMING", terms: { baseMonthlyAmountCents } }]);
    const atFloor = await preview(216_106);
    const below = await preview(216_105);
    assert.deepEqual(atFloor.warnings, []);
    assert.deepEqual(below.warnings, [
      { code: "BELOW_FLOOR", baseCents: 216_105, floorCents: 216_106 },
    ]);
  });
});
