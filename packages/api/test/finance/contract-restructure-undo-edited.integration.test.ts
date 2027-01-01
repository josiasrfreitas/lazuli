import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

const upcoming = {
  type: "SET_TERMS" as const,
  scope: "UPCOMING" as const,
  terms: { interestRatePctMonthly: 4 },
};
type Input = { scene: Scene; page: LedgerPage; overdue: string; later: string };

/** One overdue installment and one to come, of a contract that charges `interestPct` a month. */
async function edited(
  { cents = 50_000, interestPct = 2 }: { cents?: number; interestPct?: number },
  run: (input: Input) => Promise<void>,
): Promise<void> {
  const lines: [string, number][] = [
    ["2025-12-31", cents],
    ["2026-02-28", cents],
  ];
  const term: [string, string] = ["2025-12-01", "2026-12-31"];
  await scenario({ lines, interestPct, discountPct: 10, term }, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { monthlyAmountCents: cents },
    });
    const [overdue, later] = scene.ids as [string, string];
    await run({ scene, page: await ledgerPage(scene), overdue, later });
  });
}

const withInterest = async (page: LedgerPage, id: string, interest: number): Promise<void> => {
  await page.reload();
  await page.change(id, { own: { ...page.charge(id).own, interest } });
};
const latest = async ({ service, contractId }: Scene): Promise<string> => {
  const [entry] = await service.contractRestructureHistory(contractId);
  return entry!.id;
};
const blockOf = async ({ service, contractId }: Scene, id: string): Promise<string | null> => {
  const history = await service.contractRestructureHistory(contractId);
  return history.find((row) => row.id === id)!.undoBlockedBy;
};
const termsOf = async ({ tx }: Scene, id: string): Promise<unknown> => {
  const { agreedTerms } = await tx.installment.findUniqueOrThrow({ where: { id } });
  return agreedTerms;
};

/** Everything the undo could write, hidden rows included. */
async function books({ tx, contractId, orderId }: Scene): Promise<object> {
  const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  return {
    contract: await tx.contract.findUniqueOrThrow({ where: { id: contractId } }),
    order: await tx.order.findUniqueOrThrow({ where: { id: orderId } }),
    installments: await tx.installment.findMany({
      where: { orderId, deletedAt: {} },
      include: {
        adjustments: { where: { deletedAt: {} }, orderBy: { id: "asc" } },
        agreements: { where: { deletedAt: {} }, orderBy: { id: "asc" } },
      },
      orderBy: { id: "asc" },
    }),
    restructures: await tx.contractRestructure.findMany({
      where: { contractId },
      orderBy: { id: "asc" },
    }),
    changes: await tx.studentLedgerChange.findMany({
      where: { studentId },
      orderBy: { id: "asc" },
    }),
  };
}

void test("interest edited on the sheet after the contract kept the old one refuses the undo", async () => {
  await edited({}, async ({ scene, page, overdue }) => {
    await scene.confirm([upcoming]);
    const entry = await latest(scene);
    assert.equal(await blockOf(scene, entry), null);
    await withInterest(page, overdue, 1_500);
    const edit = page.ledger.changes.at(-1)!.id;
    const before = await books(scene);
    assert.deepEqual(await termsOf(scene, overdue), {
      interestRatePctMonthly: 3,
      punctualityDiscountPct: 10,
      fixedLateFeeCents: 0,
    });

    await assert.rejects(scene.undo(entry), /Parcela 1 teve multa, juros ou desconto em dia/u);
    assert.match((await blockOf(scene, entry)) ?? "", /Parcela 1 teve multa, juros ou/u);
    assert.deepEqual(await books(scene), before);

    // The way out it names: the edit is undone on the sheet, and then the contract's.
    await page.reload();
    await page.revert(edit);
    assert.equal(await blockOf(scene, entry), null);
    await scene.undo(entry);
    assert.equal(await termsOf(scene, overdue), null);
  });
});
