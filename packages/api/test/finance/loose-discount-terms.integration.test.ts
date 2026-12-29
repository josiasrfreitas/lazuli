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
function withLoose(name: string, work: Work, amountCents = -4_000): void {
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
  const charge = { ...account.charge, own };
  const preview = {
    ...page.ledger,
    charges: page.ledger.charges.map((row) => (row.id === id ? charge : row)),
  };
  await page.change(id, { own });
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
  }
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

withLoose(
  "an entry that raised the amount changes no discount",
  ({ page, id }) => {
    assert.equal(page.charge(id).cents, 25_583);
    assert.deepEqual(termsOf(page, id), [null, 4_000, 767]);
    assert.deepEqual(received(page, id), [25_583, 4_000, 767]);
    return Promise.resolve();
  },
  583,
);
