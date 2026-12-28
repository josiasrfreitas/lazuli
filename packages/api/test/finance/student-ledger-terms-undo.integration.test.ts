import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  editCharge,
  editMany,
  expectedOn,
  flipChange,
  forgiveCharges,
  giveMoreTime,
  takeTimeBack,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { LedgerCharge } from "@lazuli/validators";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

const TODAY = "2026-01-30";
type Input = { scene: Scene; page: LedgerPage; id: string };
const input = {
  lines: [
    ["2025-12-31", 30_000],
    ["2026-02-28", 30_000],
  ],
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"],
} satisfies Parameters<typeof scenario>[0];

async function ledger(run: (input: Input) => Promise<void>): Promise<void> {
  await scenario(input, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { monthlyAmountCents: 30_000 },
    });
    await run({ scene, page: await ledgerPage(scene), id: scene.ids[0]! });
  });
}

const lastChange = ({ ledger: { changes } }: LedgerPage): string => changes.at(-1)!.id;
async function saved(page: LedgerPage, { enrollments, charges }: LedgerFacts): Promise<string> {
  await page.save({
    enrollments,
    charges: charges.map((row) => ({ ...row, extended: row.extended ?? null })),
  });
  return lastChange(page);
}

const withMoreTime = ({ page, id }: Input): Promise<string> =>
  saved(
    page,
    giveMoreTime(page.ledger, { charge: page.charge(id), due: "2026-03-15", today: TODAY }),
  );
const received =
  (cents: number) =>
  async ({ page, id }: Input): Promise<string> => {
    await page.receive({ id, on: TODAY, cents });
    return lastChange(page);
  };

const deeds: Record<string, (input: Input) => Promise<string>> = {
  "more time": withMoreTime,
  "an agreement taken back": async (row) => {
    const { due } = row.page.charge(row.id);
    await withMoreTime(row);
    return saved(
      row.page,
      takeTimeBack(row.page.ledger, { charge: row.page.charge(row.id), back: due }),
    );
  },
  "interest given up": ({ page, id }) =>
    saved(page, forgiveCharges(page.ledger, { charge: page.charge(id), today: TODAY })),
  "another amount": ({ page, id }) =>
    saved(page, editCharge(page.ledger, { id, fields: { cents: 25_000 }, today: TODAY }).ledger),
  "a canceled charge": ({ page, id }) =>
    saved(page, editMany(page.ledger, { ids: [id], deed: { do: "cancel" }, today: TODAY }).ledger),
  "a part received": received(10_000),
  "all of it received": received(30_600),
  "a receipt taken off": async (row) => {
    await received(10_000)(row);
    const { page, id } = row;
    return saved(page, {
      enrollments: page.ledger.enrollments,
      charges: page.ledger.charges.map((charge) =>
        charge.id === id ? { ...charge, receipts: [], settled: null } : charge,
      ),
    });
  },
};

const owed = (facts: LedgerFacts, charge: LedgerFacts["charges"][number]): number =>
  expectedOn(accountOf(facts, charge), TODAY).total;

type Terms = Record<string, number | string | null>;
const TERMS: [string, Terms][] = [
  ["a late fee", { fixedLateFeeCents: 700 }],
  ["more interest", { interestRatePctMonthly: 5 }],
  ["no interest", { interestRatePctMonthly: null }],
  ["a scholarship", { scholarshipPct: 10, scholarshipAgreement: "Acordo" }],
  ["less for paying on time", { punctualityDiscountPct: 5 }],
];
const withoutTerms = ({
  own: _own,
  extended,
  settled: _settled,
  ...row
}: LedgerCharge): object => ({
  ...row,
  extended: extended && { ...extended, owed: 0 },
});

for (const [deed, act] of Object.entries(deeds))
  for (const [name, terms] of TERMS)
    for (const scope of ["UPCOMING", "ALL"] as const)
      for (const isRedo of [false, true])
        void test(`${isRedo ? "redoes" : "undoes"} ${deed} after the contract gets ${name} (${scope})`, async () => {
          await ledger(async (row) => {
            const { scene, page, id } = row;
            const before = page.charge(id);
            const change = await act(row);
            const done = page.charge(id);
            if (isRedo) await page.revert(change);
            await scene.confirm([{ type: "SET_TERMS", scope, terms } as never]);
            await page.reload();
            const preview = flipChange(page.ledger, change).charges.find((item) => item.id === id)!;
            await page.revert(change);
            // The books are what the page showed first, down to the cent.
            const reached = page.charge(id);
            assert.equal(
              owed(page.ledger, reached),
              owed({ ...page.ledger, charges: [preview] }, preview),
            );
            const gaveNothingUp =
              deed === "interest given up" && isRedo && name === "no interest" && scope === "ALL";
            if (
              deed !== "an agreement taken back" &&
              deed !== "a receipt taken off" &&
              !gaveNothingUp
            )
              assert.deepEqual(withoutTerms(reached), withoutTerms(isRedo ? done : before));
          });
        });

void test("undoing what was paid charges the interest of today, not the one of when it was paid", async () => {
  await ledger(async (row) => {
    const { scene, page, id } = row;
    const change = await deeds["all of it received"]!(row);
    await scene.confirm([
      { type: "SET_TERMS", scope: "ALL", terms: { interestRatePctMonthly: 5 } } as never,
    ]);
    await page.reload();
    await page.revert(change);
    assert.equal(expectedOn(accountOf(page.ledger, page.charge(id)), TODAY).interest, 1500);
  });
});

void test("an installment that the contract's edition moved is refused, saying where and what to do", async () => {
  await ledger(async (row) => {
    const { scene, page, id } = row;
    const change = await deeds["another amount"]!(row);
    await scene.confirm([
      { type: "MOVE", installmentId: id, dueDate: "2026-02-15", amountCents: 26_000 } as never,
    ]);
    await page.reload();
    const before = page.charge(id);
    await assert.rejects(
      page.revert(change),
      /alterada em Editar contrato em \d\d\/\d\d\/\d{4}.*mude direto na cobrança/u,
    );
    await page.reload();
    assert.deepEqual(page.charge(id), before);
  });
});

void test("an installment that the contract's edition took out is refused in the same way", async () => {
  await ledger(async (row) => {
    const { scene, page, id } = row;
    const change = await deeds["another amount"]!(row);
    await scene.confirm([{ type: "REMOVE", installmentId: id } as never]);
    await page.reload();
    await assert.rejects(
      page.revert(change),
      /retirada em Editar contrato.*lance uma cobrança nova/u,
    );
  });
});

void test("what was done in Editar contrato is told with its reason, and as undone once it is", async () => {
  await ledger(async ({ scene, page, id }) => {
    const told = async (): Promise<boolean[][]> => {
      const { details } = await page.reload();
      return (details.contractEdits ?? []).map(({ undone, isUndo, changes }) => [
        undone,
        isUndo,
        changes !== null,
      ]);
    };
    await scene.confirm([
      { type: "MOVE", installmentId: id, dueDate: "2026-02-15", amountCents: 26_000 } as never,
    ]);
    assert.deepEqual(await told(), [[false, false, true]]);
    const [edit] = page.ledger.details.contractEdits ?? [];
    assert.equal(edit?.contractId, scene.contractId);
    assert.ok(edit.reason.length > 0);
    await scene.undo(edit.id);
    const rows = await told();
    assert.equal(rows.length, 2);
    assert.ok(rows.some((row) => JSON.stringify(row) === JSON.stringify([true, false, true])));
    assert.ok(rows.some((row) => row[1]));
  });
});

void test("a receipt that came between an edition and its undoing leaves no old condition behind", async () => {
  for (const scope of ["UPCOMING", "ALL"] as const)
    await ledger(async ({ scene, page }) => {
      const id = scene.ids[1]!;
      const before = page.charge(id);
      await scene.confirm([
        {
          type: "SET_TERMS",
          scope,
          terms: { punctualityDiscountPct: 8, interestRatePctMonthly: 4 },
        } as never,
      ]);
      await page.reload();
      const { details } = page.ledger;
      const [edit] = details.contractEdits ?? [];
      assert.match(edit?.changes ?? "", /Desconto de pontualidade de .* para R\$ 24,00 \(8%\)/u);
      assert.match(edit?.changes ?? "", /Juros por mês de atraso de .* para R\$ 12,00 \(4%\)/u);
      await page.receive({ id, on: TODAY, cents: 27_600 });
      const receipt = lastChange(page);
      await scene.undo(edit!.id);
      await page.reload();
      // While it stands, the receipt keeps what it was given for paying on time.
      assert.equal(page.charge(id).settled?.punctual, 2400);
      await page.revert(receipt);
      assert.deepEqual(page.charge(id), before);
    });
});
