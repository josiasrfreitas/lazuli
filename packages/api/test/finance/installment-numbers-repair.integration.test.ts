import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import {
  contractsToRepair,
  repairContract,
  restoreNumbers,
  type NumberRecord,
} from "../../../../scripts/lib/installment-numbers.js";
import { scenario, type Scene } from "../support/restructure-scenario.js";

/** Four installments numbered up to 5: one was removed and added again at the end. */
const lines: [string, number][] = [
  ["2026-01-10", 10_000],
  ["2026-03-10", 10_000],
  ["2026-04-10", 10_000],
  ["2026-02-10", 10_000],
];
const OLD = [1, 3, 4, 5];
const REPAIRED = [1, 3, 4, 2];
void after(() => db.$disconnect());

async function numbers({ tx, ids }: Scene): Promise<number[]> {
  const rows = await tx.installment.findMany({ where: { id: { in: ids } } });
  return ids.map((id) => rows.find((row) => row.id === id)!.sequenceNumber);
}
async function broken(work: (scene: Scene) => Promise<void>): Promise<void> {
  await scenario({ lines }, async (scene) => {
    for (const [index, id] of scene.ids.entries())
      await scene.tx.installment.update({
        where: { id },
        data: { sequenceNumber: 100 + index },
      });
    for (const [index, id] of scene.ids.entries())
      await scene.tx.installment.update({
        where: { id },
        data: { sequenceNumber: OLD[index]! },
      });
    await work(scene);
  });
}
async function repair({ tx, contractId }: Scene): Promise<NumberRecord> {
  const saved: NumberRecord[] = [];
  await repairContract(tx, { contractId, save: (record) => saved.push(record) });
  assert.equal(saved.length, 1);
  return saved[0]!;
}

void test("finds the contract, shows the change and writes nothing in a dry run", async () => {
  await broken(async (scene) => {
    const { tx, contractId } = scene;
    const wrong = await contractsToRepair(tx as typeof db);
    assert.ok(wrong.includes(contractId));
    const [result] = await repairContract(tx, { contractId });
    assert.deepEqual(
      result!.record.numbers.map((row) => [row.from, row.to]),
      [
        [1, 1],
        [5, 2],
        [3, 3],
        [4, 4],
      ],
    );
    assert.deepEqual(await numbers(scene), OLD);
  });
});

void test("renumbers 1..n by due date once, and the reverse brings the old numbers back", async () => {
  await broken(async (scene) => {
    const { tx, contractId } = scene;
    const record = await repair(scene);
    assert.deepEqual(await numbers(scene), REPAIRED);
    assert.deepEqual(await repairContract(tx, { contractId }), []);
    const simulated = await restoreNumbers(tx, { record, write: false });
    assert.equal(simulated.outcome, "restored");
    assert.deepEqual(await numbers(scene), REPAIRED);
    const restored = await restoreNumbers(tx, { record, write: true });
    assert.equal(restored.outcome, "restored");
    assert.deepEqual(await numbers(scene), OLD);
  });
});

void test("the reverse leaves alone an order changed after the repair", async () => {
  await broken(async (scene) => {
    const record = await repair(scene);
    await scene.edit({ type: "MOVE", installmentId: scene.ids[0]!, dueDate: "2026-05-10" });
    const changed = await numbers(scene);
    const result = await restoreNumbers(scene.tx, { record, write: true });
    assert.equal(result.outcome, "changed since");
    assert.deepEqual(await numbers(scene), changed);
  });
});
