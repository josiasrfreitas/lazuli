import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { receive, scenario, type Scene } from "../support/restructure-scenario.js";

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

const withInterest = async (
  page: LedgerPage,
  { id, interest }: { id: string; interest: number },
): Promise<void> => {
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
const termsOf = async ({ tx }: Scene, id: string): Promise<object | null> => {
  const { agreedTerms } = await tx.installment.findUniqueOrThrow({ where: { id } });
  return agreedTerms as object | null;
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
    await withInterest(page, { id: overdue, interest: 1_500 });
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

void test("the same interest in money does not count as a change, whatever percentage is stored", async () => {
  await edited({ cents: 33_333, interestPct: 1.99 }, async ({ scene, page, overdue }) => {
    await scene.confirm([upcoming]);
    const entry = await latest(scene);
    await withInterest(page, { id: overdue, interest: 1_500 });
    await page.revert(page.ledger.changes.at(-1)!.id);
    // R$ 6,63 a month again, now over a percentage with other decimals than the 1.99 it came from.
    assert.equal(page.charge(overdue).own.interest, 663);
    assert.notDeepEqual(await termsOf(scene, overdue), {
      interestRatePctMonthly: 1.99,
      punctualityDiscountPct: 10,
      fixedLateFeeCents: 0,
    });
    assert.equal(await blockOf(scene, entry), null);
    await scene.undo(entry);
    assert.equal(await termsOf(scene, overdue), null);
  });
});

void test("interest edited on an installment the contract's change did not write stays and blocks nothing", async () => {
  await edited({}, async ({ scene, page, later }) => {
    await scene.confirm([upcoming]);
    await withInterest(page, { id: later, interest: 1_500 });
    const kept = await termsOf(scene, later);
    await scene.undo(await latest(scene));
    assert.deepEqual(await termsOf(scene, later), kept);
  });
});

void test("a settled installment keeps the edited interest, so the undo goes ahead", async () => {
  await edited({}, async ({ scene, page, overdue }) => {
    await scene.confirm([upcoming]);
    await withInterest(page, { id: overdue, interest: 1_500 });
    const kept = await termsOf(scene, overdue);
    await receive(scene, { id: overdue, date: "2026-01-30" });
    await scene.undo(await latest(scene));
    assert.deepEqual(await termsOf(scene, overdue), kept);
  });
});

void test("an edited installment canceled on the sheet comes back with the edited interest", async () => {
  await edited({}, async ({ scene, page, overdue }) => {
    await scene.confirm([upcoming]);
    await withInterest(page, { id: overdue, interest: 1_500 });
    await page.save({
      enrollments: page.ledger.enrollments,
      charges: page.ledger.charges.filter(({ id }) => id !== overdue),
    });
    const removal = page.ledger.changes.at(-1)!.id;
    await scene.undo(await latest(scene));
    await page.reload();
    await page.revert(removal);
    assert.equal(page.charge(overdue).own.interest, 1_500);
  });
});

void test("another amount typed on the sheet keeps the interest in money, and that refuses too", async () => {
  await edited({}, async ({ scene, page, overdue }) => {
    await scene.confirm([upcoming]);
    const entry = await latest(scene);
    await page.reload();
    await page.change(overdue, { cents: 40_000 });
    assert.equal(page.charge(overdue).own.interest, 1_000);
    await assert.rejects(scene.undo(entry), /Parcela 1 teve multa, juros ou desconto em dia/u);
  });
});
