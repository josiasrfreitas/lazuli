import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { termOf } from "@lazuli/domain/student-ledger";
import { now, receive, scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

/** R$ 900 in three uneven installments, with R$ 25 off on time: 8,3333% of the average of 300. */
const uneven = {
  lines: [
    ["2026-02-10", 40_000],
    ["2026-03-10", 25_000],
    ["2026-04-10", 25_000],
  ] as [string, number][],
  interestPct: 2,
  discountPct: 8.3333,
  term: ["2026-02-01", "2026-12-31"] as [string, string],
};

type Row = [cents: number, onTime: number | null, interest: number | null];
/** What the student's page says of each installment, in due-date order. */
async function onPage({ service, tx, contractId }: Scene): Promise<Row[]> {
  const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  const { charges, enrollments } = await service.studentLedger({ studentId, now });
  return charges
    .toSorted((left, right) => left.due.localeCompare(right.due))
    .map((charge) => {
      const enrollment = enrollments.find(({ id }) => id === charge.enrollmentId);
      const of = { charge, enrollment };
      return [charge.cents, termOf(of, "punctuality"), termOf(of, "interest")];
    });
}
async function byTotal(work: (scene: Scene) => Promise<void>): Promise<void> {
  await scenario(uneven, async (scene) => {
    const { tx, contractId } = scene;
    await tx.contract.update({
      where: { id: contractId },
      data: { pricedByTotal: true, monthlyAmountCents: 30_000, baseMonthlyAmountCents: 30_000 },
    });
    // The same terms again, so each installment starts with them in reais.
    await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { interestRatePctMonthly: 2 } },
    ]);
    await work(scene);
  });
}
const START: Row[] = [
  [40_000, 2500, 600],
  [25_000, 2500, 600],
  [25_000, 2500, 600],
];

void test("new terms of a total are the same reais in every uneven installment", async () => {
  await byTotal(async (scene) => {
    assert.deepEqual(await onPage(scene), START);
    await scene.confirm([
      { type: "SET_TERMS", scope: "UPCOMING", terms: { punctualityDiscountPct: 10 } },
    ]);
    assert.deepEqual(await onPage(scene), [
      [40_000, 3000, 600],
      [25_000, 3000, 600],
      [25_000, 3000, 600],
    ]);
    const [entry] = await scene.service.contractRestructureHistory(scene.contractId);
    await scene.undo(entry!.id);
    assert.deepEqual(await onPage(scene), START);
  });
});

void test("a new amount or installment of a total keeps the reais of the terms", async () => {
  await byTotal(async (scene) => {
    await scene.confirm([
      { type: "MOVE", installmentId: scene.ids[0]!, amountCents: 33_333 },
      { type: "ADD", orderId: scene.orderId, dueDate: "2026-05-10", amountCents: 7001 },
    ]);
    assert.deepEqual(await onPage(scene), [
      [33_333, 2500, 600],
      ...START.slice(1),
      [7001, 2500, 600],
    ]);
    const [entry] = await scene.service.contractRestructureHistory(scene.contractId);
    await scene.undo(entry!.id);
    assert.deepEqual(await onPage(scene), START);
  });
});

void test("one that was paid keeps its terms, and a discount over an installment is refused", async () => {
  await byTotal(async (scene) => {
    await receive(scene, { id: scene.ids[0]!, date: "2026-01-30" });
    await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { punctualityDiscountPct: 10 } },
    ]);
    const rows = await onPage(scene);
    assert.deepEqual(
      rows.map(([, onTime]) => onTime),
      [2500, 3000, 3000],
    );
    await assert.rejects(
      scene.preview([{ type: "SET_TERMS", scope: "ALL", terms: { punctualityDiscountPct: 90 } }]),
      /Em uma das parcelas, o desconto em dia de R\$\s270,00 é maior/u,
    );
  });
});
