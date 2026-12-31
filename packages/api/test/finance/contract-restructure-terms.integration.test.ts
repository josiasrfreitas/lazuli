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

void test("a term goes up to the day before the next enrollment, and no further into it", async () => {
  await scenario(
    { lines: [["2026-05-10", 50_000]], term: ["2026-01-01", "2026-06-30"] },
    async (scene) => {
      const { tx, contractId } = scene;
      const where = { id: contractId };
      const { studentId, payerId } = await tx.contract.findUniqueOrThrow({ where });
      const refused = (day: string, why: RegExp): Promise<void> =>
        assert.rejects(scene.preview([], day), { code: "BAD_REQUEST", message: why });
      // One that only waits for its contract.
      const waiting = await tx.registration.create({
        data: { studentId, startsOn: new Date("2026-08-01"), endsOn: new Date("2026-12-31") },
      });
      await refused(
        "2026-08-01",
        /começa em 01\/08\/2026\. O fim desta pode ir até 31\/07\/2026\. .*mude antes o início/u,
      );
      // Known only by its class, it is not entered halfway; a contract over all of it takes it in.
      const known = async (backfillReason: string | null): Promise<void> => {
        await tx.registration.update({ where: { id: waiting.id }, data: { backfillReason } });
      };
      await known("CLASS_WITHOUT_CONTRACT");
      await refused("2026-12-30", /O fim desta pode ir até 31\/07\/2026/u);
      const { resultingEndsOn } = await scene.preview([], "2026-12-31");
      assert.equal(resultingEndsOn, "2026-12-31");
      // With a charge of its own it would stay beside the contract.
      const { id: fee } = await tx.order.create({
        data: {
          payerId,
          registrationId: waiting.id,
          kind: "ENROLLMENT_FEE",
          principalAmountCents: 10_000,
          startDate: new Date("2026-08-01"),
          dueDay: 1,
        },
      });
      await refused("2026-12-31", /O fim desta pode ir até 31\/07\/2026/u);
      await tx.order.delete({ where: { id: fee } });
      // Linking keeps it apart for a contract that was undone, too.
      const undone = await tx.contract.create({
        data: { studentId, payerId, registrationId: waiting.id, deletedAt: new Date() },
      });
      await refused("2026-12-31", /O fim desta pode ir até 31\/07\/2026/u);
      await tx.contract.delete({ where: { id: undone.id } });
      await known(null);
      const { warnings } = await scene.confirm([], "2026-07-31");
      assert.deepEqual(warnings, []);
      // One given up before it began is in nobody's way.
      await tx.registration.update({
        where: { id: waiting.id },
        data: { endedOn: new Date("2026-07-20") },
      });
      await scene.confirm([], "2026-08-31");
      await tx.contract.create({
        data: {
          studentId,
          payerId,
          renewedFromId: contractId,
          startsOn: new Date("2026-07-01"),
          endsOn: new Date("2026-12-31"),
        },
      });
      await refused("2026-09-01", /começa em 01\/07\/2026\. O fim desta pode ir até 30\/06\/2026/u);
      // The two already cross: the amounts are still corrected, and the end still comes back.
      await scene.confirm([{ type: "SET_TERMS", scope: "ALL", terms: { fixedLateFeeCents: 700 } }]);
      await scene.confirm([], "2026-08-15");
      const { endsOn, fixedLateFeeCents } = await tx.contract.findUniqueOrThrow({ where });
      assert.deepEqual([endsOn, fixedLateFeeCents], [new Date("2026-08-15"), 700]);
    },
  );
});

void test("a term goes no further into an enrollment that began before it, or on the same day", async () => {
  await scenario(
    { lines: [["2027-01-20", 50_000]], term: ["2027-01-16", "2027-01-31"] },
    async (scene) => {
      const { tx, contractId } = scene;
      const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      const before = await tx.registration.create({
        data: { studentId, startsOn: new Date("2026-09-10"), endsOn: new Date("2027-02-10") },
      });
      const why =
        /vai até 10\/02\/2027 e já ocupa dias desta\. O fim desta não pode passar de 31\/01\/2027\./u;
      const refused = (day: string): Promise<void> =>
        assert.rejects(scene.preview([], day), { code: "BAD_REQUEST", message: why });
      await refused("2027-02-09");
      await refused("2027-06-19");
      const starts = async (day: string): Promise<void> => {
        await tx.registration.update({
          where: { id: before.id },
          data: { startsOn: new Date(day) },
        });
      };
      await starts("2027-01-16");
      await refused("2027-02-01");
      // Out of the way since the day before this one ends, it takes no other day of it.
      await tx.registration.update({
        where: { id: before.id },
        data: { endedOn: new Date("2027-02-01") },
      });
      const { resultingEndsOn } = await scene.confirm([], "2027-06-19");
      assert.equal(resultingEndsOn, "2027-06-19");
      const { endsOn } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      assert.deepEqual(endsOn, new Date("2027-06-19"));
    },
  );
});
