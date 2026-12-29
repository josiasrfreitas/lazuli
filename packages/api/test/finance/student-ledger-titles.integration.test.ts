import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { ledgerChargeSchema, type LedgerCharge } from "@lazuli/validators";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import { scenario, type Scene } from "../support/restructure-scenario.js";

const contract = {
  lines: [
    ["2025-12-31", 30_000],
    ["2026-01-31", 30_000],
    ["2026-02-28", 30_000],
  ] as [string, number][],
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};
const TODAY = "2026-01-30";
const TITLE = "Indicação de aluno";
const REFUSED = { code: "BAD_REQUEST", message: /escreva um título para o desconto avulso/u };
void after(() => db.$disconnect());

const run = (body: (page: LedgerPage, scene: Scene) => Promise<void>): Promise<void> =>
  scenario(contract, async (scene) => body(await ledgerPage(scene), scene));
const lastChange = ({ ledger }: LedgerPage): string => ledger.changes.at(-1)!.id;
const titleOf = ({ receipts }: LedgerCharge): string | undefined => receipts.at(-1)?.forgivenTitle;
const parse = (discountTitle: string): boolean =>
  ledgerChargeSchema.safeParse({ ...newCharge({ own: { discount: 1_000 } }), discountTitle })
    .success;
/** Undone, the charge is as it was; redone, as it had been saved. */
async function assertUndoes(page: LedgerPage, before: LedgerCharge): Promise<void> {
  const saved = page.charge(before.id);
  const change = lastChange(page);
  await page.revert(change);
  assert.deepEqual(page.charge(before.id), before);
  await page.revert(change);
  assert.deepEqual(page.charge(before.id), saved);
}

void test("what a receipt forgives needs a title, which leaves and returns with it", async () => {
  await run(async (page, scene) => {
    const id = scene.ids[0]!;
    const before = page.charge(id);
    const input = { id, on: TODAY, cents: 25_000, answer: "forgive" } as const;
    await assert.rejects(page.receive({ ...input, title: null }), REFUSED);
    await page.receive({ ...input, title: TITLE });
    assert.equal(titleOf(page.charge(id)), TITLE);
    assert.equal(page.ledger.balances[id], 0);
    await assertUndoes(page, before);
    const paid = page.charge(id);
    await page.change(id, { receipts: [], settled: null });
    assert.deepEqual(page.charge(id).receipts, []);
    await assertUndoes(page, paid);
  });
});

void test("the title of a receipt is corrected alone, and is not lost in the correction", async () => {
  await run(async (page, scene) => {
    const id = scene.ids[0]!;
    await page.receive({ id, on: TODAY, cents: 25_000, answer: "forgive", title: TITLE });
    const before = page.charge(id);
    const [receipt] = before.receipts as [LedgerCharge["receipts"][number]];
    const { forgivenTitle: _title, ...untitled } = receipt;
    await assert.rejects(page.change(id, { receipts: [untitled] }), REFUSED);
    await page.change(id, { receipts: [{ ...receipt, forgivenTitle: "Irmãos" }] });
    assert.deepEqual(page.charge(id), {
      ...before,
      receipts: [{ ...receipt, forgivenTitle: "Irmãos" }],
    });
    await assertUndoes(page, before);
  });
});

void test("another title alone leaves the times of the card as they were", async () => {
  await run(async (page, scene) => {
    const id = scene.ids[0]!;
    const given = { answer: "forgive", title: TITLE, method: "CREDIT" } as const;
    await page.receive({ id, on: TODAY, cents: 25_000, ...given });
    const where = { allocations: { some: { installmentId: id } } };
    await scene.tx.paymentEntry.updateMany({ where, data: { externalInstallments: 3 } });
    await page.reload();
    const [receipt] = page.charge(id).receipts as [LedgerCharge["receipts"][number]];
    await page.change(id, { receipts: [{ ...receipt, forgivenTitle: "Irmãos" }] });
    const entry = await scene.tx.paymentEntry.findFirstOrThrow({
      where: { ...where, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(titleOf(page.charge(id)), "Irmãos");
    assert.equal(entry.externalInstallments, 3);
  });
});

void test("a discount typed on the charge needs a title, also to grow, and keeps it", async () => {
  await run(async (page, scene) => {
    const id = scene.ids[2]!;
    const before = page.charge(id);
    const own = { ...before.own, discount: 5_000 };
    await assert.rejects(page.change(id, { own }), REFUSED);
    await page.change(id, { own, discountTitle: TITLE });
    assert.equal(page.charge(id).discountTitle, TITLE);
    await assertUndoes(page, before);
    const given = page.charge(id);
    await assert.rejects(page.change(id, { discountTitle: undefined }), REFUSED);
    await page.change(id, { discountTitle: "Irmãos" });
    assert.deepEqual(page.charge(id), { ...given, discountTitle: "Irmãos" });
    await assertUndoes(page, given);
    // Another amount and a smaller discount keep it; without the discount it is gone.
    await page.change(id, { cents: 28_000, own: { ...own, discount: 4_000 } });
    assert.equal(page.charge(id).discountTitle, "Irmãos");
    await page.change(id, { cents: 30_000, own: before.own });
    assert.deepEqual(page.charge(id), before);
  });
});

void test("below what was agreed for everybody, the title stays with the discount", async () => {
  await run(async (page, scene) => {
    const terms = { fixedDiscountCents: 2_000 };
    await scene.confirm([{ type: "SET_TERMS", scope: "ALL", terms }]);
    await page.reload();
    const id = scene.ids[2]!;
    const { own } = page.charge(id);
    await page.change(id, { own: { ...own, discount: 3_000 }, discountTitle: TITLE });
    const before = page.charge(id);
    const less = { ...own, discount: 1_000 };
    await assert.rejects(page.change(id, { own: less, discountTitle: undefined }), REFUSED);
    await page.change(id, { own: less });
    assert.equal(page.charge(id).own.discount, 1_000);
    assert.equal(page.charge(id).discountTitle, TITLE);
    await assertUndoes(page, before);
    // The same as agreed is no discount of this charge alone, so there is nothing to name.
    await page.change(id, { own: { ...own, discount: 2_000 }, discountTitle: undefined });
    assert.equal(page.charge(id).own.discount, undefined);
    assert.equal(page.charge(id).discountTitle, undefined);
  });
});

void test("the title of a paid charge is corrected alone", async () => {
  await run(async (page, scene) => {
    const id = scene.ids[2]!;
    const own = { ...page.charge(id).own, discount: 5_000 };
    await page.change(id, { own, discountTitle: TITLE });
    await page.receive({ id, on: TODAY, cents: page.ledger.balances[id]! });
    const before = page.charge(id);
    assert.ok(before.settled);
    await page.change(id, { discountTitle: "Irmãos" });
    assert.deepEqual(page.charge(id), { ...before, discountTitle: "Irmãos" });
    await assertUndoes(page, before);
  });
});

void test("the reason is kept by itself, apart from the title and the sentence", async () => {
  await run(async (page, scene) => {
    const id = scene.ids[2]!;
    const { enrollments, charges } = page.ledger;
    const own = { ...page.charge(id).own, discount: 5_000 };
    const discountTitle = "Bolsa. Motivo: mérito";
    const wanted = charges.map((row) => (row.id === id ? { ...row, own, discountTitle } : row));
    await page.save({ enrollments, charges: wanted }, { discountReason: "Boas notas" });
    const said = (): string | null | undefined => page.ledger.changes.at(-1)?.discountReason;
    assert.equal(said(), "Boas notas");
    await page.revert(lastChange(page));
    await page.revert(lastChange(page));
    assert.equal(said(), "Boas notas");
    assert.equal(page.charge(id).discountTitle, discountTitle);
    await page.change(id, { description: "Outra nota" });
    assert.equal(said(), null);
  });
});

void test("a new charge of a student has its title too", async () => {
  await run(async (page) => {
    const charge = newCharge({ own: { discount: 1_000 } });
    const save = (row: LedgerCharge): ReturnType<LedgerPage["save"]> =>
      page.save({
        enrollments: page.ledger.enrollments,
        charges: [...page.ledger.charges, row],
      });
    await assert.rejects(save(charge), REFUSED);
    await save({ ...charge, discountTitle: TITLE });
    assert.equal(page.charge(charge.id).discountTitle, TITLE);
  });
});

void test("a discount given before titles stays without one until it grows", async () => {
  await run(async (page, scene) => {
    const [late, , later] = scene.ids as [string, string, string];
    for (const [installmentId, role] of [
      [late, null],
      [later, "FIXED_DISCOUNT"],
    ] as const)
      await scene.tx.installmentAdjustment.create({
        data: { installmentId, role, type: "DISCOUNT", amountCents: -3_000 },
      });
    await page.reload();
    for (const id of [late, later]) {
      const before = page.charge(id);
      assert.equal(before.own.discount, 3_000);
      assert.equal(before.discountTitle, undefined);
      await page.change(id, { description: "Outra nota" });
      assert.equal(page.charge(id).discountTitle, undefined);
      const more = { ...before.own, discount: 4_000 };
      await assert.rejects(page.change(id, { own: more }), REFUSED);
      await page.change(id, { own: more, discountTitle: TITLE });
      assert.equal(page.charge(id).discountTitle, TITLE);
      await page.revert(lastChange(page));
      assert.equal(page.charge(id).discountTitle, undefined);
      assert.equal(page.charge(id).own.discount, 3_000);
    }
  });
});

void test("a receipt from before titles is corrected and undone without asking for one", async () => {
  await run(async (page, scene) => {
    const id = scene.ids[0]!;
    await page.receive({ id, on: TODAY, cents: 25_000, answer: "forgive", title: TITLE });
    await scene.tx.installmentAdjustment.updateMany({
      where: { installmentId: id },
      data: { title: null },
    });
    await page.reload();
    const before = page.charge(id);
    assert.equal(titleOf(before), undefined);
    await page.change(id, { receipts: before.receipts.map((row) => ({ ...row, method: "CASH" })) });
    assert.equal(titleOf(page.charge(id)), undefined);
    assert.equal(page.charge(id).settled?.forgiven, before.settled?.forgiven);
    await assertUndoes(page, before);
  });
});

void test("rearranging the contract keeps the title with its discount", async () => {
  await run(async (page, scene) => {
    const [, soon, later] = scene.ids as [string, string, string];
    const own = { ...page.charge(later).own, discount: 5_000 };
    await page.change(later, { own, discountTitle: TITLE });
    const before = page.charge(later);
    const title = async (): Promise<string | undefined> => {
      await page.reload();
      assert.equal(page.charge(later).own.discount, 5_000);
      return page.charge(later).discountTitle;
    };
    const line = { dueDate: "2026-04-15", amountCents: 20_000 };
    for (const operation of [
      { type: "SHIFT", installmentId: soon, months: 1 },
      { type: "MOVE", installmentId: later, ...line },
      { type: "SET_TERMS", scope: "ALL", terms: { fixedDiscountCents: 1_000 } },
    ] as const) {
      await scene.confirm([operation]);
      const { id: restructureId } = await scene.tx.contractRestructure.findFirstOrThrow({
        where: { contractId: scene.contractId },
        orderBy: { createdAt: "desc" },
      });
      assert.equal(await title(), TITLE);
      await scene.undo(restructureId);
      assert.equal(await title(), TITLE);
      assert.deepEqual(page.charge(later), before);
    }
  });
});

void test("a title has from 3 to 30 characters, without the spaces around it", () => {
  assert.deepEqual(
    ["ab", "  ab  ", "abc", "a".repeat(30), "a".repeat(31)].map((title) => parse(title)),
    [false, false, true, true, false],
  );
});
