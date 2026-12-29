import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  chargeStatus,
  statementOf,
  withoutLastReceipt,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { installmentDetails } from "../../src/finance/index.js";
import { pricesOf } from "../support/ledger-saves.js";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import {
  giveBack,
  now,
  reason,
  receive,
  scenario,
  type Scene,
} from "../support/restructure-scenario.js";

/**
 * Waivers and corrections were written as CORRECTION and are now a discount or interest of the
 * charges. Until the old rows are converted, both kinds stand side by side and have to say the same.
 */
void after(() => db.$disconnect());

const DAYS = ["2026-01-30", "2026-03-01"];
const contract = {
  lines: [
    ["2025-12-31", 50_000],
    ["2026-03-31", 50_000],
  ] as [string, number][],
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};

/** Every waiver and correction written so far, as the version before this one left it. */
const writeAsBefore = ({ tx, ids }: Scene): Promise<number> => tx.$executeRaw`
  UPDATE "InstallmentAdjustment" SET type = 'CORRECTION'
  WHERE installment_id = ANY(${ids}::uuid[]) AND (
    role IN ('RECEIPT_REPLACED_INTEREST', 'RECEIPT_FORGIVENESS', 'BACKDATED_INTEREST',
      'BACKDATED_FORGIVENESS')
    OR (role = 'AGREEMENT_FORGIVENESS' AND amount_cents < 0)
    OR renegotiation_id IS NOT NULL
  )`;
/** The conversion that comes after this version: only the type changes. */
const convert = ({ tx, ids }: Scene): Promise<number> => tx.$executeRaw`
  UPDATE "InstallmentAdjustment"
  SET type = (CASE WHEN amount_cents < 0 THEN 'DISCOUNT' ELSE 'INTEREST' END)::"InstallmentAdjustmentType"
  WHERE installment_id = ANY(${ids}::uuid[]) AND type = 'CORRECTION'`;

/** What the page, the lists and the books say, without what differs in each run. */
async function told(scene: Scene, page: LedgerPage): Promise<object> {
  const ledger = await page.reload();
  const details = await installmentDetails(scene.tx, scene.ids);
  const books = await scene.tx.installmentAdjustment.findMany({
    where: { installmentId: { in: scene.ids } },
    select: {
      role: true,
      amountCents: true,
      chargeOnly: true,
      reason: true,
      effectiveDate: true,
    },
    orderBy: [{ role: "asc" }, { amountCents: "asc" }, { effectiveDate: "asc" }],
  });
  return {
    schedule: await scene.schedule(),
    books,
    charges: scene.ids.map((id) => {
      const charge = page.charge(id);
      const account = accountOf(ledger, charge);
      const { settled, extended, own, cents } = charge;
      return {
        settled,
        extended,
        own,
        cents,
        balance: ledger.balances[id],
        discountCents: details.get(id)?.discountCents,
        prices: pricesOf({ ...ledger, charges: [charge] }).map((row) => ({
          ...row,
          id: null,
        })),
        days: DAYS.map((on) => {
          const { rows, left } = statementOf(account, on);
          return {
            left,
            status: chargeStatus(account, on),
            rows: JSON.parse(
              JSON.stringify(rows).replaceAll(/[\da-f]{8}-[\da-f-]{27}/gu, "id"),
            ) as object,
          };
        }),
      };
    }),
  };
}

type Step = () => Promise<void>;
type Case = (scene: Scene, input: { page: LedgerPage; step: Step }) => Promise<void>;
/** Runs the case with new rows, old ones, old ones under new ones, and old ones converted. */
function sameWithOldRows(name: string, work: Case): void {
  void test(name, async () => {
    const run = async (kind: "new" | "old" | "mixed" | "converted"): Promise<object[]> => {
      const seen: object[] = [];
      let old = 0;
      await scenario(contract, async (scene) => {
        await scene.tx.contract.update({
          where: { id: scene.contractId },
          data: { monthlyAmountCents: 50_000 },
        });
        const page = await ledgerPage(scene);
        const step = async (): Promise<void> => {
          const where = {
            type: "CORRECTION" as const,
            installmentId: { in: scene.ids },
          };
          if (kind === "new")
            assert.equal(
              await scene.tx.installmentAdjustment.count({
                where: { ...where, deletedAt: {} },
              }),
              0,
            );
          else if (kind !== "mixed" || seen.length === 0) old += await writeAsBefore(scene);
          if (kind === "converted") await convert(scene);
          seen.push(await told(scene, page));
        };
        await work(scene, { page, step });
      });
      assert.equal(old > 0, kind !== "new");
      return seen;
    };
    const current = await run("new");
    assert.deepEqual(await run("old"), current);
    assert.deepEqual(await run("mixed"), current);
    assert.deepEqual(await run("converted"), current);
  });
}

const facts = ({ enrollments, charges }: LedgerFacts): Parameters<LedgerPage["save"]>[0] => ({
  enrollments,
  charges: charges.map((row) => ({ ...row, extended: row.extended ?? null })),
});

sameWithOldRows(
  "waived interest: received, cancelled and undone on the page",
  async (scene, on) => {
    const { page, step } = on;
    const id = scene.ids[0]!;
    await receive(scene, {
      id,
      date: "2026-01-30",
      cents: 20_000,
      charges: { interestCents: 0 },
    });
    await step();
    assert.equal(page.ledger.balances[id], 30_000);
    const before = page.charge(id);
    await page.save(facts(withoutLastReceipt<LedgerFacts>(page.ledger, id)));
    await step();
    assert.equal(page.ledger.balances[id], 50_000);
    await page.revert(page.ledger.changes.at(-1)!.id);
    await step();
    assert.deepEqual(page.charge(id), before);
  },
);

sameWithOldRows(
  "charges waived twice, the first receipt cancelled",
  async (scene, { page, step }) => {
    const id = scene.ids[0]!;
    const first = await receive(scene, {
      id,
      date: "2026-01-15",
      cents: 10_000,
      charges: { lateFeeCents: 700, forgiveCharges: true },
    });
    await step();
    await receive(scene, {
      id,
      date: "2026-01-30",
      cents: 10_000,
      charges: { interestCents: 0 },
    });
    await step();
    assert.equal(page.ledger.balances[id], 30_000);
    await giveBack(scene, first);
    await step();
    assert.equal(page.ledger.balances[id], 40_000);
  },
);

sameWithOldRows("a payment entered before a waiver, then cancelled", async (scene, { step }) => {
  const id = scene.ids[0]!;
  await receive(scene, {
    id,
    date: "2026-01-30",
    cents: 10_000,
    charges: { forgiveCharges: true },
  });
  await step();
  const earlier = await receive(scene, {
    id,
    date: "2026-01-10",
    cents: 20_000,
  });
  await step();
  const corrections = await scene.tx.installmentAdjustment.findMany({
    where: {
      installmentId: id,
      role: { in: ["BACKDATED_FORGIVENESS", "BACKDATED_INTEREST"] },
    },
    orderBy: { amountCents: "asc" },
  });
  // Less interest to post, and so less of it to waive: one entry of each sign.
  assert.deepEqual(
    corrections.map((row) => [row.role, Math.sign(row.amountCents), row.chargeOnly]),
    [
      ["BACKDATED_INTEREST", -1, true],
      ["BACKDATED_FORGIVENESS", 1, true],
    ],
  );
  await giveBack(scene, earlier);
  await step();
});

const actor = { actorName: "Financeiro", now };
async function negotiate(
  scene: Scene,
  input: { id: string; reductionCents: number },
): Promise<void> {
  const { id: installmentId, reductionCents } = input;
  const request = {
    rows: [{ installmentId, reductionCents, forgiveCharges: false }],
    newDueDate: "2026-04-20",
  };
  const { version } = await scene.service.previewTreatment(request, now);
  await scene.service.confirmTreatment(
    { ...request, version, commandId: randomUUID(), reason },
    actor,
  );
}
/** Undone only after the page said what would be owed. */
async function undoNegotiation(scene: Scene, id: string): Promise<number | null> {
  const options = await scene.service.treatmentUndoOptions(id);
  assert.equal(options?.blocker, null);
  assert.notEqual(options.balanceAfterCents, null);
  await scene.service.undoTreatment({ agreementId: options.id, reason }, actor);
  return options.balanceAfterCents;
}

sameWithOldRows("a negotiation that waives, a receipt after it and the undo", async (scene, on) => {
  const { page, step } = on;
  const id = scene.ids[0]!;
  await negotiate(scene, { id, reductionCents: 600 });
  await step();
  await receive(scene, { id, date: "2026-01-30", cents: 10_000 });
  await step();
  const balance = await undoNegotiation(scene, id);
  await step();
  assert.equal(page.ledger.balances[id], balance);
});

sameWithOldRows("a contract edit that corrects interest, and its undo", async (scene, { step }) => {
  const id = scene.ids[0]!;
  await receive(scene, {
    id,
    date: "2026-01-20",
    cents: 10_000,
    charges: { forgiveCharges: true },
  });
  await receive(scene, { id, date: "2026-01-30", cents: 10_000 });
  await step();
  const moved = await scene.edit({
    type: "MOVE",
    installmentId: id,
    dueDate: "2026-01-15",
  });
  await step();
  const corrected = await scene.tx.installmentAdjustment.count({
    where: {
      installmentId: id,
      role: { in: ["BACKDATED_FORGIVENESS", "BACKDATED_INTEREST"] },
    },
  });
  assert.ok(corrected > 0);
  await scene.undo(moved);
  await step();
});

/** Lowers one installment by a collective agreement of the contract. */
async function renegotiate(scene: Scene, id: string): Promise<void> {
  const request = {
    contractId: scene.contractId,
    installmentIds: [id],
    newAmountCents: 40_000,
  };
  const { version } = await scene.service.previewRenegotiation(request, now);
  await scene.service.confirmRenegotiation(
    {
      ...request,
      version,
      commandId: randomUUID(),
      reason,
      acknowledged: true,
    },
    actor,
  );
}

sameWithOldRows("a collective reduction, received and edited", async (scene, { page, step }) => {
  const id = scene.ids[1]!;
  await renegotiate(scene, id);
  await step();
  assert.equal(page.ledger.balances[id], 40_000);
  await receive(scene, { id, date: "2026-01-30", cents: 10_000 });
  await step();
  const moved = await scene.edit({
    type: "MOVE",
    installmentId: id,
    dueDate: "2026-04-15",
  });
  await step();
  await scene.undo(moved);
  await step();
});

sameWithOldRows("a new deadline after a collective reduction", async (scene, { step }) => {
  const id = scene.ids[0]!;
  await scene.tx.contract.update({
    where: { id: scene.contractId },
    data: { interestRatePctMonthly: 0 },
  });
  await renegotiate(scene, id);
  await negotiate(scene, { id, reductionCents: 0 });
  await step();
  // The reduction belongs to no receipt, so what undoing leaves is already known.
  assert.equal(await undoNegotiation(scene, id), 40_000);
  await step();
});

void test("the discount of an installment leaves out what was waived of its charges", async () => {
  await scenario(contract, async (scene) => {
    const [late, soon] = scene.ids as [string, string];
    const discountOf = async (id: string): Promise<number | undefined> => {
      const found = await installmentDetails(scene.tx, [id]);
      return found.get(id)?.discountCents;
    };
    await receive(scene, {
      id: late,
      date: "2026-01-20",
      cents: 10_000,
      charges: { lateFeeCents: 700, forgiveCharges: true },
    });
    await receive(scene, {
      id: late,
      date: "2026-01-25",
      cents: 1_000,
      charges: { interestCents: 0 },
    });
    const waived = await scene.tx.installmentAdjustment.findMany({
      where: { installmentId: late, type: "DISCOUNT" },
    });
    assert.ok(waived.length >= 2 && waived.every((row) => row.chargeOnly));
    assert.equal(await discountOf(late), 0);
    await receive(scene, {
      id: late,
      date: "2026-01-30",
      charges: { grantPunctualityDiscount: true, forgiveCharges: true },
    });
    assert.equal(await discountOf(late), 5_000);
    await renegotiate(scene, soon);
    const details = await installmentDetails(scene.tx, [soon]);
    assert.deepEqual([details.get(soon)?.discountCents, details.get(soon)?.negotiated], [0, true]);
  });
});
