import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  expectedOn,
  termOf,
  withOwnTerm,
  type Charge,
  type TermName,
} from "@lazuli/domain/student-ledger";
import { pricesOf } from "../support/ledger-saves.js";
import { ledgerPage, type LedgerPage } from "../support/ledger-scenario.js";
import { scenario, type Scene } from "../support/restructure-scenario.js";

/**
 * Older screens and the import wrote discounts straight on the installment, apart from its fixed
 * discount. The agreed percentages have to be the same money where they are changed and received.
 */
void after(() => db.$disconnect());

const contract = {
  lines: [["2026-03-31", 25_000]] as [string, number][],
  interestPct: 3,
  discountPct: 16,
  term: ["2026-01-01", "2026-12-31"] as [string, string],
};
/** A month late: the interest of a whole month, and the discount that can still be granted. */
const MONTH_LATE = "2026-04-30";
const TERMS: TermName[] = ["discount", "punctuality", "interest"];

const termsOf = ({ ledger, charge }: LedgerPage, id: string): (number | null)[] => {
  const row = charge(id);
  const enrollment = ledger.enrollments.find((item) => item.id === row.enrollmentId);
  return TERMS.map((name) => termOf({ charge: row, enrollment }, name));
};
function received({ ledger, charge }: LedgerPage, id: string): number[] {
  const { base, punctual, interest } = expectedOn(accountOf(ledger, charge(id)), MONTH_LATE);
  return [base, punctual, interest];
}

type Type = "DISCOUNT" | "CORRECTION";
type Work = (input: { scene: Scene; page: LedgerPage; id: string }) => Promise<void>;
function withLoose(named: string | { name: string; amountCents: number }, work: Work): void {
  const { name, amountCents } =
    typeof named === "string" ? { name: named, amountCents: -4_000 } : named;
  const types: Type[] = amountCents < 0 ? ["DISCOUNT", "CORRECTION"] : ["CORRECTION"];
  for (const type of types)
    void test(`${name} (${type})`, () =>
      scenario(contract, async (scene) => {
        const id = scene.ids[0]!;
        await scene.tx.contract.update({
          where: { id: scene.contractId },
          data: { monthlyAmountCents: 25_000 },
        });
        await scene.tx.installmentAdjustment.create({
          data: {
            installmentId: id,
            type,
            amountCents,
            reason: "Valor combinado antes",
            effectiveDate: new Date("2026-01-10"),
          },
        });
        await work({ scene, page: await ledgerPage(scene), id });
      }));
}

/** Typed on the page and saved: what it showed before is what stays. */
async function type(
  page: LedgerPage,
  { id, terms }: { id: string; terms: [TermName, number | null][] },
): Promise<Charge> {
  const account = accountOf(page.ledger, page.charge(id));
  let { own } = account.charge;
  for (const [name, cents] of terms) own = withOwnTerm(account, { own, name, cents });
  // A discount that grows has a name.
  const discountTitle = own.discount ? "Valor combinado" : undefined;
  const charge = { ...account.charge, own, discountTitle };
  const preview = {
    ...page.ledger,
    charges: page.ledger.charges.map((row) => (row.id === id ? charge : row)),
  };
  await page.change(id, { own, discountTitle });
  assert.deepEqual(pricesOf(page.ledger), pricesOf(preview));
  return page.charge(id);
}

withLoose("changing and receiving say the same terms", ({ page, id }) => {
  assert.deepEqual(termsOf(page, id), [4_000, 4_000, 630]);
  assert.deepEqual(received(page, id), [21_000, 4_000, 630]);
  // Only what the loose entry changes is of the charge itself.
  assert.deepEqual(page.charge(id).own, { discount: 4_000, interest: 630 });
  return Promise.resolve();
});

withLoose("without the discount it follows the contract again", async ({ scene, page, id }) => {
  const prices = pricesOf(page.ledger);
  for (const cents of [0, null]) {
    const before = page.charge(id);
    const { own } = await type(page, { id, terms: [["discount", cents]] });
    assert.deepEqual(own, {});
    assert.deepEqual(termsOf(page, id), [null, 4_000, 750]);
    assert.deepEqual(received(page, id), [25_000, 4_000, 750]);
    const stored = await scene.tx.installment.findUniqueOrThrow({ where: { id } });
    assert.equal(stored.agreedTerms, null);
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.deepEqual(termsOf(page, id), [4_000, 4_000, 630]);
    assert.deepEqual(page.charge(id), before);
    assert.deepEqual(pricesOf(page.ledger), prices);
  }
});

withLoose(
  "a lower discount undone owes the same as before, redone and undone again",
  async (input) => {
    const { scene, page, id } = input;
    const prices = pricesOf(page.ledger);
    await type(page, { id, terms: [["discount", 3_000]] });
    const lower = pricesOf(page.ledger);
    const { id: change } = page.ledger.changes.at(-1)!;
    for (const _turn of [1, 2]) {
      await page.revert(change);
      assert.deepEqual(pricesOf(page.ledger), prices);
      await page.revert(change);
      assert.deepEqual(pricesOf(page.ledger), lower);
    }
    await page.revert(change);
    const where = { installmentId: id };
    const [entry, ...others] = await scene.tx.installmentAdjustment.findMany({ where });
    assert.deepEqual([entry?.role, entry?.amountCents, others], [null, -4_000, []]);
  },
);

withLoose("named and then taken out, it comes back with its name", async ({ page, id }) => {
  await page.change(id, { discountTitle: "Valor combinado" });
  const [before, prices] = [page.charge(id), pricesOf(page.ledger)];
  for (const cents of [0, 3_000]) {
    const own = cents === 0 ? {} : { ...before.own, discount: cents };
    await page.change(id, { own, discountTitle: cents === 0 ? undefined : "Outro nome" });
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.deepEqual(page.charge(id), before);
    assert.deepEqual(pricesOf(page.ledger), prices);
  }
});

withLoose("a discount given after it left is redone as it was given", async ({ page, id }) => {
  await type(page, { id, terms: [["discount", 0]] });
  await type(page, { id, terms: [["discount", 4_000]] });
  const given = pricesOf(page.ledger);
  const [left, gave] = page.ledger.changes.slice(-2).map((change) => change.id);
  await page.revert(gave!);
  await page.revert(gave!);
  assert.deepEqual(pricesOf(page.ledger), given);
  await page.revert(gave!);
  await page.revert(left!);
  assert.deepEqual(received(page, id), [21_000, 4_000, 630]);
  assert.equal(page.charge(id).discountTitle, undefined);
});

for (const discount of [1_000, 3_000, 5_000, 9_000])
  withLoose(`the discount changed to ${discount} keeps the other terms`, async ({ page, id }) => {
    await type(page, { id, terms: [["discount", discount]] });
    assert.deepEqual(termsOf(page, id), [discount, 4_000, 630]);
    assert.deepEqual(received(page, id), [25_000 - discount, 4_000, 630]);
  });

withLoose("a term typed is the one charged", async ({ page, id }) => {
  await type(page, {
    id,
    terms: [
      ["punctuality", 5_000],
      ["interest", 1_050],
    ],
  });
  assert.deepEqual(termsOf(page, id), [4_000, 5_000, 1_050]);
  assert.deepEqual(received(page, id), [21_000, 5_000, 1_050]);
});

withLoose("a new amount keeps the entry and the terms", async ({ page, id }) => {
  await page.change(id, { cents: 30_000 });
  assert.deepEqual(termsOf(page, id), [4_000, 4_000, 630]);
  assert.deepEqual(received(page, id), [26_000, 4_000, 630]);
});

withLoose("a name given to it changes no price", async ({ scene, page, id }) => {
  const before = pricesOf(page.ledger);
  const { own } = page.charge(id);
  await page.change(id, { discountTitle: "Valor combinado" });
  assert.deepEqual(pricesOf(page.ledger), before);
  assert.deepEqual(page.charge(id).own, own);
  const stored = await scene.tx.installment.findUniqueOrThrow({ where: { id } });
  assert.equal(stored.agreedTerms, null);
});

withLoose(
  { name: "an entry that raised the amount changes no discount", amountCents: 583 },
  ({ page, id }) => {
    assert.equal(page.charge(id).cents, 25_583);
    assert.deepEqual(termsOf(page, id), [null, 4_000, 767]);
    assert.deepEqual(received(page, id), [25_583, 4_000, 767]);
    return Promise.resolve();
  },
);

withLoose("a field cleared to type again loses no term", ({ page, id }) => {
  const account = accountOf(page.ledger, page.charge(id));
  const { own } = account.charge;
  const typed = (from: Charge["own"], cents: number | null): Charge["own"] =>
    withOwnTerm(account, { own: from, name: "discount", cents });
  assert.deepEqual(typed(own, null), {});
  assert.deepEqual(typed(typed(own, null), 4_000), own);
  assert.deepEqual(typed(typed(own, 0), 3_000), typed(own, 3_000));
  // What was typed over the agreed one is not of the discount.
  const other = { ...own, interest: 1_050 };
  assert.deepEqual(typed(typed(other, null), 3_000), { discount: 3_000, interest: 1_050 });
  return Promise.resolve();
});

void test("charges let go are no discount, and leave the terms as they are", async () => {
  await scenario(contract, async (scene) => {
    const id = scene.ids[0]!;
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { monthlyAmountCents: 25_000 },
    });
    const entry = { installmentId: id, chargeOnly: true, effectiveDate: new Date("2026-01-10") };
    await scene.tx.installmentAdjustment.createMany({
      data: [
        { ...entry, type: "LATE_FEE", amountCents: 900, reason: "Multa" },
        { ...entry, type: "DISCOUNT", amountCents: -900, reason: "Perdão da multa" },
      ],
    });
    const page = await ledgerPage(scene);
    assert.deepEqual(page.charge(id).own, {});
    assert.deepEqual(termsOf(page, id), [null, 4_000, 750]);
  });
});
