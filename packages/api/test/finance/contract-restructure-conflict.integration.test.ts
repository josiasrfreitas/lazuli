import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { now, reason, scenario, type Scene } from "../support/restructure-scenario.js";

const lines: [string, number][] = [["2026-03-10", 50_000]];
const term: [string, string] = ["2026-01-01", "2026-12-31"];
type Request = [ContractRestructurePreview["operations"], string?];
void after(() => db.$disconnect());

/** What a tab holds after reviewing: the request and the version it saw. */
async function review(
  scene: Scene,
  [operations, extendEndsOn]: Request,
): Promise<() => Promise<void>> {
  const { version } = await scene.preview(operations, extendEndsOn);
  return async () => {
    await scene.service.confirmContractRestructure({
      actorName: "Remanejamento",
      now,
      values: {
        contractId: scene.contractId,
        operations,
        ...(extendEndsOn && { extendEndsOn }),
        version,
        commandId: randomUUID(),
        reason,
      },
    });
  };
}
const CHANGED = { code: "CONFLICT", message: /^Este contrato mudou enquanto você editava/ };

void test("two tabs extend the same contract: the second is told, and the first one stands", async () => {
  await scenario({ lines, term }, async (scene) => {
    const first = await review(scene, [[], "2027-06-30"]);
    // Earlier than the date the first tab saves, so its own check would call it a mistyped date.
    const second = await review(scene, [[], "2027-03-31"]);
    await first();
    await assert.rejects(second(), CHANGED);
    const { endsOn } = await scene.tx.contract.findUniqueOrThrow({
      where: { id: scene.contractId },
    });
    assert.deepEqual(endsOn, new Date("2027-06-30"));
  });
});

void test("a change to the installment itself is a conflict, not an invalid request", async () => {
  await scenario({ lines, term }, async (scene) => {
    const installmentId = scene.ids[0]!;
    const first = await review(scene, [[{ type: "REMOVE", installmentId }]]);
    const second = await review(scene, [
      [{ type: "MOVE", installmentId, dueDate: "2026-05-10", amountCents: 40_000 }],
    ]);
    await first();
    await assert.rejects(second(), CHANGED);
    assert.deepEqual(await scene.schedule(), []);
  });
});
