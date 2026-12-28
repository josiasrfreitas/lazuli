import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import { accountOf, owedToday } from "@lazuli/domain/student-ledger";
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
/** What the student's page says these installments are worth today. */
async function onPage({ tx, service, contractId }: Scene, ids: readonly string[]): Promise<number> {
  const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  const ledger = await service.studentLedger({ studentId, now });
  return ledger.charges
    .filter(({ id }) => ids.includes(id))
    .reduce((sum, charge) => sum + owedToday(accountOf(ledger, charge), ledger.today), 0);
}
const chargesOf = async (...day: Parameters<typeof owed>): Promise<number> => {
  const { charges } = await owed(...day);
  return charges;
};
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
    assert.equal(await chargesOf(scene, { id: dueToday, on: "2026-03-01" }), 2_000);
    assert.deepEqual([await kept(scene, 1), await kept(scene, 2)], [null, null]);
    assert.equal(await chargesOf(scene, { id: later, on: TODAY }), 0);
    await scene.undo(await lastEntry(scene));
    assert.equal(await kept(scene), null);
    assert.equal(await chargesOf(scene, { id: dueToday, on: "2026-03-01" }), 1_000);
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
    assert.equal(await chargesOf(scene, { id, on: TODAY }), 2_000);
    await assert.rejects(
      scene.preview([{ type: "SET_TERMS", scope: "ALL", terms: RATE }]),
      /Altere ao menos uma condição/,
    );
    await scene.undo(await lastEntry(scene));
    assert.equal(await chargesOf(scene, { id, on: TODAY }), 1_000);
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
    assert.equal(await chargesOf(scene, { id, on: "2026-03-03" }), 2_000);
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
      await assert.rejects(owed(scene, { id: scene.ids[2]!, on: TODAY }), /invalid_type/u);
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
      /queryRawUnsafe/u,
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

/** R$ 300 each: one late, one late and paid in part, one still to come. */
const twoLate = {
  lines: [
    ["2025-10-10", 30_000],
    ["2025-11-10", 30_000],
    ["2026-02-10", 30_000],
  ] as [string, number][],
  interestPct: 0,
  discountPct: 0,
  term: ["2025-10-01", "2026-12-31"] as [string, string],
};
type Reached = { count: number; beforeCents: number; afterCents: number };
type Terms = Extract<Parameters<Scene["preview"]>[0][number], { type: "SET_TERMS" }>["terms"];
/** Changes the terms and proves that the review said what the page shows before and after. */
async function changed(scene: Scene, terms: Terms): Promise<Reached> {
  const late = scene.ids.slice(0, 2);
  const before = await onPage(scene, late);
  const { termsReach } = await scene.confirm([{ type: "SET_TERMS", scope: "ALL", terms }]);
  const { overdue } = termsReach!;
  assert.deepEqual([overdue.beforeCents, overdue.afterCents], [before, await onPage(scene, late)]);
  return overdue;
}

void test("the review counts the late fee of each overdue one, as the page does", async () => {
  await scenario(twoLate, async (scene) => {
    await receive(scene, { id: scene.ids[1]!, date: "2025-11-10", cents: 15_000 });
    // By hand, on 30/01: 112 days of 2% over 300 and 81 days over 150, with R$ 5 for each one.
    const [whole, half] = [30_000 + 2240 + 500, 15_000 + 810 + 500];
    const agreed = { interestRatePctMonthly: 2, fixedLateFeeCents: 500, punctualityDiscountPct: 5 };
    assert.deepEqual(await changed(scene, agreed), {
      count: 2,
      beforeCents: 45_000,
      afterCents: whole + half,
    });
    const steps: [Terms, number][] = [
      [{ fixedLateFeeCents: 700 }, whole + half + 400],
      [{ fixedLateFeeCents: 0 }, whole + half - 1000],
      [{ fixedLateFeeCents: 500 }, whole + half],
      [{ interestRatePctMonthly: null }, 46_000],
      [{ interestRatePctMonthly: 2 }, whole + half],
    ];
    for (const [terms, cents] of steps) {
      const { afterCents } = await changed(scene, terms);
      assert.equal(afterCents, cents, JSON.stringify(terms));
    }
    // A scholarship takes the discount of who pays on time, and the ones already late had lost it.
    const scholarship = { scholarshipPct: 10, scholarshipAgreement: "Acordo com a família" };
    const { afterCents } = await changed(scene, scholarship);
    assert.equal(afterCents, whole + half);
    const [granted, charged] = await scene.service.contractRestructureHistory(scene.contractId);
    await scene.undo(granted!.id);
    await scene.undo(charged!.id);
    assert.equal(await onPage(scene, scene.ids.slice(0, 2)), 46_000);
  });
});

void test("a new late fee from now on leaves what is overdue as the page had it", async () => {
  await scenario(twoLate, async (scene) => {
    const late = scene.ids.slice(0, 2);
    const terms = { fixedLateFeeCents: 500, interestRatePctMonthly: 2 };
    const { termsReach } = await scene.confirm([{ type: "SET_TERMS", scope: "UPCOMING", terms }]);
    assert.deepEqual(termsReach, {
      scope: "UPCOMING",
      keepingOldTerms: 2,
      overdue: { count: 0, beforeCents: 0, afterCents: 0 },
    });
    assert.equal(await onPage(scene, late), 60_000);
  });
});

void test("a late fee already charged is not added to the review again", async () => {
  await scenario(twoLate, async (scene) => {
    await changed(scene, { fixedLateFeeCents: 500 });
    await receive(scene, {
      id: scene.ids[0]!,
      date: TODAY,
      cents: 10_500,
      charges: { lateFeeCents: 500, interestCents: 0 },
    });
    // 200 are left of the first one, whose late fee was paid, and 300 with a late fee of the other.
    assert.deepEqual(await changed(scene, { fixedLateFeeCents: 700 }), {
      count: 2,
      beforeCents: 50_500,
      afterCents: 50_700,
    });
  });
});

void test("a scholarship and the new tuition on chosen installments are one change", async () => {
  await scenario(contract, async (scene) => {
    const [overdue, , later] = scene.ids as [string, string, string];
    const scholarship = { scholarshipPct: 10, scholarshipAgreement: "Acordo com a família" };
    await scene.confirm([
      { type: "MOVE", installmentId: later, amountCents: 45_000 },
      { type: "SET_TERMS", scope: "UPCOMING", terms: scholarship },
    ]);
    const principal = async (id: string): Promise<number> => {
      const { principal: cents } = await owed(scene, { id, on: TODAY });
      return cents;
    };
    assert.deepEqual([await principal(overdue), await principal(later)], [50_000, 45_000]);
    await scene.undo(await lastEntry(scene));
    assert.deepEqual([await principal(overdue), await principal(later)], [50_000, 50_000]);
  });
});
