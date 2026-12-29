import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { termOf } from "@lazuli/domain/student-ledger";
import { now, receive, scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

type Row = [cents: number, discount: number | null, onTime: number | null, interest: number | null];
async function page({ service, tx, contractId }: Scene): Promise<{
  rows: Row[];
  monthly: number | null;
  byTotal: boolean;
}> {
  const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  const { charges, enrollments } = await service.studentLedger({ studentId, now });
  const enrollment = enrollments.find((row) => row.contractId === contractId);
  const rows = charges
    .filter(({ canceled }) => !canceled)
    .toSorted((left, right) => left.due.localeCompare(right.due))
    .map((charge): Row => {
      const of = { charge, enrollment };
      return [
        charge.cents,
        termOf(of, "discount"),
        termOf(of, "punctuality"),
        termOf(of, "interest"),
      ];
    });
  return { rows, monthly: enrollment!.monthly, byTotal: enrollment!.byTotal === true };
}
const undoLast = async (scene: Scene): Promise<void> => {
  const [entry] = await scene.service.contractRestructureHistory(scene.contractId);
  assert.equal(entry!.undoBlockedBy, null);
  await scene.undo(entry!.id);
};

/** R$ 300 a month, R$ 30 off on time and R$ 6 of interest; January is overdue on January 30th. */
const LINES: [string, number][] = [
  ["2026-01-10", 30_000],
  ["2026-02-10", 30_000],
  ["2026-03-10", 30_000],
  ["2026-04-10", 30_000],
];
const AGREED: { interestPct: number; discountPct: number; term: [string, string] } = {
  interestPct: 2,
  discountPct: 10,
  term: ["2026-01-01", "2026-12-31"],
};
async function monthlyContract(work: (scene: Scene) => Promise<void>): Promise<void> {
  await scenario({ lines: LINES, ...AGREED }, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { monthlyAmountCents: 30_000, baseMonthlyAmountCents: 30_000 },
    });
    await work(scene);
  });
}
const FIRST: Row = [30_000, null, 3000, 600];

void test("a fixed discount goes to the coming installments only, and comes back", async () => {
  await monthlyContract(async (scene) => {
    await receive(scene, { id: scene.ids[1]!, date: "2026-01-29" });
    const before = await page(scene);
    // R$ 30 and R$ 6 again, now over R$ 250.
    const plan = await scene.confirm([
      {
        type: "SET_TERMS",
        scope: "UPCOMING",
        keepOwn: true,
        terms: {
          fixedDiscountCents: 5000,
          punctualityDiscountPct: 12,
          interestRatePctMonthly: 2.4,
        },
      },
    ]);
    assert.equal(plan.changes, "Desconto fixo de não combinado para R$ 50,00");
    const { rows } = await page(scene);
    assert.deepEqual(
      rows.map(([cents, discount]) => [cents, discount ?? 0]),
      [
        [30_000, 0],
        [30_000, 0],
        [30_000, 5000],
        [30_000, 5000],
      ],
    );
    for (const row of rows) assert.deepEqual(row.slice(2), [3000, 600]);
    // A second one replaces the first, and each goes back on its own.
    await scene.confirm([
      {
        type: "SET_TERMS",
        scope: "UPCOMING",
        keepOwn: true,
        terms: { fixedDiscountCents: 0, punctualityDiscountPct: 10, interestRatePctMonthly: 2 },
      },
    ]);
    const again = await page(scene);
    assert.deepEqual(again.rows.at(-1), FIRST);
    await undoLast(scene);
    assert.deepEqual(await page(scene), { ...before, rows });
    const [, first] = await scene.service
      .contractRestructureHistory(scene.contractId)
      .then((all) => all.filter(({ kind }) => kind === "RESTRUCTURE"));
    await scene.undo(first!.id);
    assert.deepEqual(await page(scene), before);
  });
});

void test("a discount agreed for one installment outlives the one of the contract", async () => {
  await monthlyContract(async (scene) => {
    await scene.tx.installmentAdjustment.create({
      data: {
        installmentId: scene.ids[2]!,
        type: "DISCOUNT",
        role: "FIXED_DISCOUNT",
        amountCents: -10_000,
        reason: "Combinado só nesta",
      },
    });
    await scene.confirm([
      { type: "SET_TERMS", scope: "UPCOMING", terms: { fixedDiscountCents: 5000 } },
    ]);
    const { rows } = await page(scene);
    assert.deepEqual(
      rows.map(([, discount]) => discount ?? 0),
      [0, 5000, 10_000, 5000],
    );
    await assert.rejects(
      scene.preview([
        { type: "SET_TERMS", scope: "UPCOMING", terms: { fixedDiscountCents: 30_001 } },
      ]),
      /o desconto de R\$\s300,01 é maior/u,
    );
  });
});

void test("another amount for each installment makes a total, with the same reais in all", async () => {
  await monthlyContract(async (scene) => {
    const before = await page(scene);
    // 300 overdue, 300, 200 and 300, and one more of 150: R$ 1.250 in five, 250 on average.
    const plan = await scene.confirm([
      {
        type: "SET_TERMS",
        scope: "UPCOMING",
        keepOwn: true,
        terms: {
          pricedByTotal: true,
          monthlyAmountCents: 25_000,
          punctualityDiscountPct: 12,
          interestRatePctMonthly: 2.4,
        },
      },
      { type: "MOVE", installmentId: scene.ids[2]!, amountCents: 20_000 },
      { type: "ADD", orderId: scene.orderId, dueDate: "2026-05-10", amountCents: 15_000 },
    ]);
    assert.match(plan.changes, /^Valor combinado por mês passa a ser pelo total; Média das/u);
    assert.doesNotMatch(plan.changes, /Juros|pontualidade/u);
    const { rows, ...agreed } = await page(scene);
    assert.deepEqual(agreed, { monthly: 25_000, byTotal: true });
    assert.deepEqual(
      rows.map(([cents, , onTime, interest]) => [cents, onTime, interest]),
      [30_000, 30_000, 20_000, 30_000, 15_000].map((cents) => [cents, 3000, 600]),
    );
    await undoLast(scene);
    assert.deepEqual(await page(scene), before);
  });
});

void test("terms agreed for one installment stay when others change, and take what is new", async () => {
  await monthlyContract(async (scene) => {
    // R$ 12 of interest only in March.
    await scene.tx.installment.update({
      where: { id: scene.ids[2]! },
      data: {
        agreedTerms: {
          interestRatePctMonthly: 4,
          punctualityDiscountPct: 10,
          fixedLateFeeCents: 0,
        },
      },
    });
    await scene.confirm([
      {
        type: "SET_TERMS",
        scope: "UPCOMING",
        keepOwn: true,
        // R$ 320 a month with R$ 40 off on time and the same R$ 6 of interest.
        terms: {
          monthlyAmountCents: 32_000,
          punctualityDiscountPct: 12.5,
          interestRatePctMonthly: 1.875,
        },
      },
      ...scene.ids.slice(1).map((installmentId) => ({
        type: "MOVE" as const,
        installmentId,
        amountCents: 32_000,
      })),
    ]);
    const { rows } = await page(scene);
    assert.deepEqual(rows, [
      FIRST,
      [32_000, null, 4000, 600],
      [32_000, null, 4000, 1200],
      [32_000, null, 4000, 600],
    ]);
  });
});

void test("a new installment comes with the fixed discount, and leaves with it", async () => {
  await monthlyContract(async (scene) => {
    const before = await page(scene);
    await scene.confirm([
      {
        type: "SET_TERMS",
        scope: "UPCOMING",
        keepOwn: true,
        terms: {
          fixedDiscountCents: 5000,
          punctualityDiscountPct: 12,
          interestRatePctMonthly: 2.4,
        },
      },
      {
        type: "ADD",
        orderId: scene.orderId,
        dueDate: "2026-05-10",
        amountCents: 25_000,
        fixedDiscountCents: 5000,
      },
    ]);
    const { rows } = await page(scene);
    assert.deepEqual(rows.at(-1), [30_000, 5000, 3000, 600]);
    await undoLast(scene);
    assert.deepEqual(await page(scene), before);
  });
});

void test("the review tells the amounts as the list has them, with the discount apart", async () => {
  await monthlyContract(async (scene) => {
    const discounted = {
      type: "SET_TERMS",
      scope: "UPCOMING",
      keepOwn: true,
      terms: { fixedDiscountCents: 1000 },
    } as const;
    // R$ 330 less the R$ 10 of the discount this same change brings.
    const plan = await scene.confirm([
      discounted,
      { type: "MOVE", installmentId: scene.ids[2]!, amountCents: 32_000 },
    ]);
    assert.match(plan.changes, /Parcela 3: valor de R\$ 300,00 para R\$ 330,00/u);
    const { rows } = await page(scene);
    assert.deepEqual(rows[2]!.slice(0, 2), [33_000, 1000]);
    const removal = await scene.preview([{ type: "REMOVE", installmentId: scene.ids[3]! }]);
    assert.match(removal.changes, /Parcela 4 removida: 10\/04\/2026, R\$ 300,00/u);
  });
});
