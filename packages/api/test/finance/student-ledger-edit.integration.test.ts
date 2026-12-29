import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  editCharge,
  editMany,
  expectedOn,
  forgiveCharges,
  shiftTuition,
  takeTimeBack,
  withPaidOnDue,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { catalogBook } from "../support/ledger-sales.js";
import { assertSaves } from "../support/ledger-saves.js";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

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
void after(() => db.$disconnect());

const run = (work: (page: LedgerPage, scene: Scene) => Promise<void>): Promise<void> =>
  scenario(contract, async (scene) => work(await ledgerPage(scene), scene));
const idsOf = ({ ids }: Scene): [string, string, string] => ids as [string, string, string];

void test("one installment changes alone, or takes the next ones and the period with it", async () => {
  await run(async (page, scene) => {
    const [, soon, last] = idsOf(scene);
    const alone = editCharge(page.ledger, {
      id: soon,
      fields: { due: "2026-02-15", cents: 28_000 },
      today: TODAY,
    });
    assert.deepEqual([alone.count, alone.asked.length], [1, 0]);
    await assertSaves(page, alone.ledger);
    assert.equal(page.charge(last).due, "2026-02-28");
    const wide = editCharge(page.ledger, {
      id: soon,
      fields: { due: "2026-04-15", cents: 25_000 },
      reach: "next",
      today: TODAY,
    });
    assert.equal(wide.count, 2);
    await assertSaves(page, wide.ledger);
    assert.deepEqual(
      [soon, last].map((id) => [page.charge(id).due, page.charge(id).cents]),
      [
        ["2026-04-15", 25_000],
        ["2026-04-30", 25_000],
      ],
    );
    assert.ok(page.ledger.enrollments[0]!.end >= page.charge(last).due);
  });
});

const placed = (page: LedgerPage, ids: string[]): string[] => [
  ...ids.map((id) => page.charge(id).due),
  page.ledger.enrollments[0]!.end,
];
void test("the open installments go forward and back by any of the three ways, in one change", async () => {
  await run(async (page, scene) => {
    const ids = idsOf(scene);
    const [paid, soon, last] = ids;
    await page.receive({ id: paid, on: "2025-12-31", cents: 27_000 });
    const enrollmentId = page.ledger.enrollments[0]!.id;
    const due = { 1: "2026-02-28", [-1]: "2026-01-31" };
    for (const move of [
      (months: 1 | -1) =>
        editCharge(page.ledger, {
          id: soon,
          fields: { due: due[months] },
          reach: "next",
          today: TODAY,
        }).ledger,
      (months: 1 | -1) =>
        editMany(page.ledger, { ids, deed: { do: "months", months }, today: TODAY }).ledger,
      (months: 1 | -1) => shiftTuition(page.ledger, { enrollmentId, months, today: TODAY })!.ledger,
    ]) {
      const before = placed(page, ids);
      await assertSaves(page, move(1));
      assert.deepEqual(placed(page, ids), ["2025-12-31", "2026-02-28", "2026-03-31", "2027-01-31"]);
      await assertSaves(page, move(-1));
      assert.deepEqual(placed(page, ids), before);
    }
    assert.equal(page.charge(last).due, "2026-02-28");
  });
});

void test("more time over a new amount and new terms charges what the preview said", async () => {
  await run(async (page, scene) => {
    const [late] = idsOf(scene);
    for (const reading of ["more", "wrong"] as const) {
      const edited = editCharge(page.ledger, {
        id: late,
        fields: {
          due: "2026-02-15",
          cents: 24_000,
          own: { interest: 1_200, discount: 1_000 },
          discountTitle: "Atraso combinado",
        },
        reading,
        today: TODAY,
      });
      assert.equal(edited.asked.length, 1);
      await assertSaves(page, edited.ledger);
      await page.revert(page.ledger.changes.at(-1)!.id);
    }
  });
});

void test("time is given again to a charge that already had it, and taken back one by one", async () => {
  await run(async (page, scene) => {
    const [late] = idsOf(scene);
    await scene.service.confirmTreatment(
      ...(await treatment(scene, { id: late, on: "2026-01-10", due: "2026-01-20" })),
    );
    await page.reload();
    const first = page.charge(late).extended!;
    assert.deepEqual([first.on, first.from], ["2026-01-10", "2026-01-20"]);
    const again = editCharge(page.ledger, {
      id: late,
      fields: { due: "2026-02-20" },
      today: TODAY,
    });
    assert.equal(again.asked.length, 1);
    await assertSaves(page, again.ledger);
    const second = page.charge(late).extended!;
    assert.equal(second.on, TODAY);
    assert.ok(second.owed > first.owed);
    const given = page.ledger.details.agreements.find(({ undone }) => !undone);
    assert.equal(given!.previousDue, "2026-01-20");
    // The day of the same agreement was typed wrong: one agreement, with the other date.
    const corrected = editCharge(page.ledger, {
      id: late,
      fields: { due: "2026-02-25" },
      today: TODAY,
    });
    await assertSaves(page, corrected.ledger);
    const standing = page.ledger.details.agreements.filter(({ undone }) => !undone);
    assert.deepEqual(
      standing.map(({ on, newDue }) => [on, newDue]),
      [
        [TODAY, "2026-02-25"],
        ["2026-01-10", "2026-01-20"],
      ],
    );
    await assertSaves(
      page,
      takeTimeBack(page.ledger, { charge: page.charge(late), back: standing[0]! }),
    );
    assert.deepEqual(page.charge(late).extended, first);
    const wrong = editCharge(page.ledger, {
      id: late,
      fields: { due: "2026-01-05" },
      today: TODAY,
    });
    await assertSaves(page, wrong.ledger);
    assert.equal(page.charge(late).extended, null);
  });
});

void test("late charges are given up in whole or in part, also after more time or a short payment", async () => {
  await run(async (page, scene) => {
    const [late] = idsOf(scene);
    const forgive = (cents?: number): LedgerFacts =>
      forgiveCharges<LedgerFacts>(page.ledger, { charge: page.charge(late), cents, today: TODAY });
    await assertSaves(page, forgive(200));
    assert.equal(page.charge(late).extended!.forgiven, 200);
    await assertSaves(page, forgive());
    assert.equal(expectedOn(accountOf(page.ledger, page.charge(late)), TODAY).interest, 0);
    const [given] = page.ledger.details.agreements;
    await assertSaves(page, takeTimeBack(page.ledger, { charge: page.charge(late), back: given! }));
    assert.equal(page.charge(late).extended, null);
    const time = editCharge(page.ledger, { id: late, fields: { due: "2026-02-20" }, today: TODAY });
    await assertSaves(page, time.ledger);
    await assertSaves(page, forgive());
    await page.revert(page.ledger.changes.at(-1)!.id);
    await page.revert(page.ledger.changes.at(-2)!.id);
    await page.receive({ id: late, on: "2026-01-20", cents: 10_000, answer: "open" });
    await assertSaves(page, forgive());
  });
});

void test("a charge paid in part is charged again when its date, amount or interest was wrong", async () => {
  for (const fields of [
    { due: "2026-01-25" },
    { due: "2026-01-10" },
    { cents: 25_000 },
    { own: { interest: 1_500 } },
    { due: "2026-02-20", own: { interest: 0 } },
  ])
    await run(async (page, scene) => {
      const [late] = idsOf(scene);
      await page.receive({ id: late, on: "2026-01-15", cents: 10_000, answer: "open" });
      await page.receive({ id: late, on: "2026-01-22", cents: 5_000, answer: "open" });
      const before = page.charge(late).settled;
      const edited = editCharge(page.ledger, {
        id: late,
        fields: { ...fields },
        reading: "wrong",
        today: TODAY,
      });
      await assertSaves(page, edited.ledger);
      assert.notDeepEqual(page.charge(late).settled, before);
    });
});

void test("more time on a charge paid in part keeps what each payment was charged", async () => {
  await run(async (page, scene) => {
    const [late] = idsOf(scene);
    await page.receive({ id: late, on: "2026-01-15", cents: 10_000, answer: "open" });
    const given = editCharge(page.ledger, {
      id: late,
      fields: { due: "2026-02-20" },
      today: TODAY,
    });
    await assertSaves(page, given.ledger);
    const wrong = editCharge(page.ledger, {
      id: late,
      fields: { due: "2026-01-20" },
      today: TODAY,
    });
    await assertSaves(page, wrong.ledger);
  });
});

void test("a paid charge goes up and stays open, or down and leaves credit", async () => {
  await run(async (page, scene) => {
    const [, soon] = idsOf(scene);
    await page.receive({ id: soon, on: TODAY, cents: 27_000 });
    const edit = (cents: number): ReturnType<typeof editCharge<StudentLedger>> =>
      editCharge(page.ledger, { id: soon, fields: { cents }, today: TODAY });
    await assertSaves(page, edit(35_000).ledger);
    assert.equal(page.ledger.balances[soon], 5_000);
    await page.revert(page.ledger.changes.at(-1)!.id);
    const lower = edit(20_000);
    assert.equal(lower.surplus, 10_000);
    await assertSaves(page, lower.ledger);
    assert.deepEqual(page.ledger.enrollments[0]!.credits, [{ from: soon, cents: 10_000 }]);
  });
});

void test("money given back leaves the charge open, canceled or for another day in the same save", async () => {
  await run(async (page, scene) => {
    const [late, soon] = idsOf(scene);
    const giveBack = async (
      id: string,
      then: (after: StudentLedger) => LedgerFacts,
    ): Promise<void> => {
      const [receipt] = page.charge(id).receipts;
      const refunds = [{ receiptId: receipt!.id, on: TODAY, method: "PIX" as const }];
      const change = { receipts: [{ ...receipt!, cents: 0 }] };
      const after = await page.preview({ id, change, extra: { refunds } });
      await assertSaves(page, { ...then(after), extra: { refunds } });
      await page.revert(page.ledger.changes.at(-1)!.id);
    };
    await page.receive({ id: soon, on: TODAY, cents: 27_000 });
    await page.receive({ id: late, on: "2026-01-20", cents: 30_400 });
    const cancel = { do: "cancel" } as const;
    for (const id of [soon, late]) {
      await giveBack(id, (after) => after);
      await giveBack(
        id,
        (after) => editMany(after, { ids: [id], deed: cancel, today: TODAY }).ledger,
      );
      for (const reading of ["more", "wrong"] as const)
        await giveBack(id, (after) => {
          const fields = { due: "2026-02-20" };
          return editCharge(after, { id, fields, reading, today: TODAY }).ledger;
        });
    }
    await giveBack(late, (after) =>
      forgiveCharges(after, { charge: after.charges.find(({ id }) => id === late)!, today: TODAY }),
    );
  });
});

void test("several charges change, are canceled, come back and leave together", async () => {
  await run(async (page, scene) => {
    const ids = idsOf(scene);
    const [late, soon, last] = ids;
    const many = (
      deed: Parameters<typeof editMany>[1]["deed"],
    ): ReturnType<typeof editMany<StudentLedger>> =>
      editMany(page.ledger, { ids, deed, today: TODAY });
    for (const deed of [
      { do: "cents", cents: 26_000 },
      { do: "months", months: 2 },
      { do: "due", due: "2026-03-05" },
      { do: "own", own: { lateFee: 500, discount: 2_000 } },
      { do: "own", own: { lateFee: 0, interest: 0, punctuality: 0, discount: 0 } },
      { do: "forgive" },
    ] as const) {
      const { ledger } = many(deed);
      const titled = (row: LedgerCharge): LedgerCharge =>
        row.own.discount ? { ...row, discountTitle: "Para todas" } : row;
      await assertSaves(page, { ...ledger, charges: ledger.charges.map((row) => titled(row)) });
      await page.revert(page.ledger.changes.at(-1)!.id);
    }
    await page.receive({ id: soon, on: TODAY, cents: 27_000 });
    const canceled = many({ do: "cancel" });
    assert.deepEqual(
      canceled.kept.map(({ charge: { id } }) => id),
      [soon],
    );
    await assertSaves(page, canceled.ledger);
    assert.deepEqual(
      ids.map((id) => page.charge(id).canceled),
      [true, false, true],
    );
    await assertSaves(page, many({ do: "reactivate" }).ledger);
    await assertSaves(page, many({ do: "remove" }).ledger);
    assert.ok(!page.ledger.charges.some(({ id }) => id === late || id === last));
  });
});

void test("a book changes date and leaves by installment or whole, and comes back with its sale", async () => {
  await run(async (page, scene) => {
    const stageId = await catalogBook(scene);
    const enrollmentId = page.ledger.enrollments[0]!.id;
    const rows = ["2026-01-31", "2026-02-28", "2026-03-31"].map((due) =>
      newCharge({ kind: "MATERIAL", description: "Essentials 1", enrollmentId, due, cents: 3_000 }),
    );
    const book = rows.map(({ id }) => id);
    await page.save(
      {
        enrollments: page.ledger.enrollments,
        charges: [...page.ledger.charges, ...rows],
      },
      { books: [{ stageIds: [stageId], chargeIds: book, seenPriceCents: null }] },
    );
    const many = (ids: string[], deed: Parameters<typeof editMany>[1]["deed"]): LedgerFacts =>
      editMany<LedgerFacts>(page.ledger, { ids, deed, today: TODAY }).ledger;
    const orders = (): Promise<number> =>
      scene.tx.order.count({ where: { cancelledAt: null, material: { stageId } } });
    await assertSaves(page, many(book, { do: "months", months: 1 }));
    assert.deepEqual(
      book.map((id) => page.charge(id).due),
      ["2026-02-28", "2026-03-31", "2026-04-30"],
    );
    await assertSaves(page, many(book.slice(0, 1), { do: "remove" }));
    assert.equal(await orders(), 1);
    await page.revert(page.ledger.changes.at(-1)!.id);
    await assertSaves(page, many(book, { do: "cancel" }));
    assert.equal(await orders(), 0);
    await assertSaves(page, many(book, { do: "reactivate" }));
    await assertSaves(page, many(book, { do: "remove" }));
    assert.equal(await orders(), 0);
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.equal(await orders(), 1);
    assert.equal(new Set(book.map((id) => page.ledger.details.sales[id])).size, 1);
  });
});

void test("one charge comes back from a sale canceled as a whole", async () => {
  await run(async (page, scene) => {
    const [late, soon] = idsOf(scene);
    await scene.tx.order.update({
      where: { id: scene.orderId },
      data: { cancelledAt: now, cancelledReason: "Cancelado inteiro" },
    });
    await page.reload();
    const back = editMany(page.ledger, {
      ids: [soon],
      deed: { do: "reactivate" },
      today: TODAY,
    });
    await assertSaves(page, back.ledger);
    assert.deepEqual([page.charge(late).canceled, page.charge(soon).canceled], [true, false]);
  });
});

void test("installments of a fee change enrollment one by one or together, and go back", async () => {
  await run(async (page) => {
    const [enrollment] = page.ledger.enrollments;
    const [first, second] = ["2026-03-10", "2026-04-10"].map((due) =>
      newCharge({ due, description: "Prova em duas vezes" }),
    ) as [LedgerCharge, LedgerCharge];
    await page.save(
      {
        enrollments: page.ledger.enrollments,
        charges: [...page.ledger.charges, first, second],
      },
      { sales: [{ chargeIds: [first.id, second.id] }] },
    );
    const { sales } = page.ledger.details;
    assert.equal(sales[first.id], sales[second.id]);
    const move = (id: string, enrollmentId: string | null): LedgerFacts =>
      editCharge<LedgerFacts>(page.ledger, { id, fields: { enrollmentId }, today: TODAY }).ledger;
    await assertSaves(page, move(first.id, enrollment!.id));
    assert.notEqual(page.ledger.details.sales[first.id], page.ledger.details.sales[second.id]);
    await page.revert(page.ledger.changes.at(-1)!.id);
    const both = {
      ...page.ledger,
      charges: page.ledger.charges.map((row) =>
        row.id === first.id || row.id === second.id
          ? { ...row, enrollmentId: enrollment!.id }
          : row,
      ),
    };
    await assertSaves(page, both);
    assert.equal(page.ledger.details.sales[first.id], page.ledger.details.sales[second.id]);
  });
});

void test("several already paid are recorded for what the panel says, each as if paid alone", async () => {
  for (const takesDiscount of [true, false])
    await run(async (page, scene) => {
      const ids = idsOf(scene);
      const [late, partly, ahead] = ids;
      await page.receive({ id: partly, on: TODAY, cents: 10_000, answer: "open" });
      // One overdue, one paid in part and one still to come, chosen together.
      const work = (): ReturnType<typeof withPaidOnDue<StudentLedger>> =>
        withPaidOnDue(page.ledger, { ids, today: TODAY, takesDiscount, newId: () => randomUUID() });
      const paying = work();
      const alone = [late, ahead].map((id) => {
        const on = page.charge(id).due < TODAY ? page.charge(id).due : TODAY;
        const { base, total } = expectedOn(accountOf(page.ledger, page.charge(id)), on);
        return { id, on, cents: takesDiscount ? total : base };
      });
      assert.deepEqual(
        alone.map(({ cents }) => cents),
        takesDiscount ? [27_000, 27_000] : [30_000, 30_000],
      );
      assert.equal(paying.received, takesDiscount ? 54_000 : 60_000);
      assert.equal(paying.punctual, 6_000);
      assert.deepEqual(
        paying.kept.map(({ charge, why }) => [charge.id, why]),
        [[partly, "partial"]],
      );
      await page.save(paying.ledger);
      const written = await scene.tx.paymentEntry.findMany({
        where: { allocations: { some: { installmentId: { in: [late, ahead] } } } },
        select: { amountCents: true },
      });
      assert.equal(
        written.reduce((sum, { amountCents }) => sum + amountCents, 0),
        paying.received,
      );
      await page.revert(page.ledger.changes.at(-1)!.id);
      await assertSaves(page, work().ledger);
      for (const { id, on, cents } of alone) {
        assert.deepEqual(
          page.charge(id).receipts.map((row) => [row.on, row.cents]),
          [[on, cents]],
        );
        assert.equal(page.ledger.balances[id], 0);
      }
    });
});

/** More time given on an earlier day, by the screen of today. */
async function treatment(
  scene: Scene,
  { id, on, due }: { id: string; on: string; due: string },
): Promise<Parameters<Scene["service"]["confirmTreatment"]>> {
  const values = {
    rows: [{ installmentId: id, reductionCents: 0, forgiveCharges: false }],
    newDueDate: due,
  };
  const at = new Date(`${on}T12:00:00Z`);
  const { version } = await scene.service.previewTreatment(values, at);
  return [
    { ...values, version, commandId: randomUUID(), reason: "Prazo pedido pela família" },
    { actorName: "Financeiro", now: at },
  ];
}

void test("an installment keeps its number when it is given time, on every screen", async () => {
  await run(async (page, scene) => {
    const { service, contractId } = scene;
    const [first, soon, last] = idsOf(scene);
    const numbers = async (): Promise<Record<string, string>> => {
      const list = await service.installments(
        { contractId, view: "all", page: 1, pageSize: 25 },
        now,
      );
      assert.ok("rows" in list);
      const listed = Object.fromEntries(
        list.rows.map((row) => [
          row.installmentId,
          `${row.sequenceNumber} de ${row.scheduleTotal}`,
        ]),
      );
      const { places } = page.ledger.details;
      assert.deepEqual(
        Object.fromEntries(
          Object.entries(places).map(([id, row]) => [id, `${row.at} de ${row.of}`]),
        ),
        listed,
      );
      return listed;
    };
    const before = { [first]: "1 de 3", [soon]: "2 de 3", [last]: "3 de 3" };
    assert.deepEqual(await numbers(), before);
    // Given by the window that negotiates, and once more on the page.
    const negotiated = { id: first, on: TODAY, due: "2026-03-20" };
    await service.confirmTreatment(...(await treatment(scene, negotiated)));
    await page.reload();
    assert.deepEqual(await numbers(), before);
    const given = editCharge(page.ledger, {
      id: first,
      fields: { due: "2026-03-25" },
      reading: "more",
      today: TODAY,
    });
    await page.save(given.ledger);
    assert.deepEqual([page.charge(first).due, !!page.charge(first).extended], ["2026-03-25", true]);
    assert.deepEqual(await numbers(), before);
    // The order is numbered again by this one, and the time given still changes nothing.
    await page.change(last, { due: "2026-03-05" });
    assert.deepEqual(await numbers(), before);
    await page.change(soon, { canceled: true });
    assert.deepEqual(await numbers(), before);
    const { enrollments, charges } = page.ledger;
    const extra = newCharge({
      kind: "TUITION",
      description: "",
      enrollmentId: enrollments[0]!.id,
      due: "2026-04-10",
      cents: 30_000,
    });
    await page.save({ enrollments, charges: [...charges, extra] });
    assert.deepEqual(await numbers(), {
      [first]: "1 de 4",
      [soon]: "2 de 4",
      [last]: "3 de 4",
      [extra.id]: "4 de 4",
    });
    await page.save({
      enrollments: page.ledger.enrollments,
      charges: page.ledger.charges.filter(({ id }) => id !== extra.id),
    });
    assert.deepEqual(await numbers(), before);
    const shifted = shiftTuition(page.ledger, {
      enrollmentId: enrollments[0]!.id,
      months: 1,
      today: TODAY,
    });
    await page.save(shifted!.ledger);
    assert.deepEqual(await numbers(), before);
    // An old order that lost a row without numbering the rest again.
    await scene.tx.installment.update({ where: { id: soon }, data: { deletedAt: now } });
    await page.reload();
    assert.deepEqual(await numbers(), { [first]: "1 de 3", [last]: "3 de 3" });
  });
});

void test("terms that pass what the charge is worth are refused saying what to change", async () => {
  const refused: { change: Partial<LedgerCharge>; why: RegExp }[] = [
    { change: { own: { discount: 60_000 } }, why: /R\$\s600,00 é maior.*Diminua o desconto/u },
    { change: { own: { discount: 28_000, punctuality: 3_000 } }, why: /Diminua um dos dois/u },
    { change: { own: { punctuality: 30_001 } }, why: /Diminua o desconto em dia/u },
    { change: { cents: 1_000 }, why: /em dia de R\$\s30,00 é maior que o valor de R\$\s10,00/u },
    { change: { own: { interest: 2_147_483_647 } }, why: /Diminua os juros/u },
  ];
  for (const { change, why } of refused)
    await run(async (page, scene) => {
      const later = idsOf(scene)[2];
      const { own } = page.charge(later);
      // The contract of the fixture asks for another tuition: these are what 10% of R$ 300 is.
      const terms = { ...own, punctuality: 3_000, ...change.own };
      await assert.rejects(page.change(later, { ...change, own: terms, discountTitle: "Acerto" }), {
        code: "BAD_REQUEST",
        message: why,
      });
    });
});

void test("a discount of the whole charge is saved, undone, and leaves the other terms as they were", async () => {
  await run(async (page, scene) => {
    const later = idsOf(scene)[2];
    const before = page.charge(later);
    await page.change(later, {
      own: { ...before.own, discount: before.cents },
      discountTitle: "Cortesia",
    });
    assert.equal(page.ledger.balances[later], 0);
    const changeId = page.ledger.changes.at(-1)!.id;
    await page.revert(changeId);
    assert.deepEqual(page.charge(later), before);
    await page.revert(changeId);
    // Taken off by hand it is the same charge again.
    await page.change(later, { own: before.own, discountTitle: undefined });
    assert.deepEqual(page.charge(later), before);
    assert.equal(page.ledger.balances[later], 30_000);
  });
});

void test("one payment above what the books hold is refused in words", async () => {
  await run(async (page, scene) => {
    const [first, second] = idsOf(scene);
    const cents = 2_147_483_647;
    const paid = [first, second].map((id) => page.paid({ id, on: TODAY, cents, answer: "keep" }));
    const charges = page.ledger.charges.map((row) => {
      const at = [first, second].indexOf(row.id);
      return paid[at]?.wanted.charges.find(({ id }) => id === row.id) ?? row;
    });
    const receiptIds = paid.map(({ receiptId }) => receiptId);
    await assert.rejects(
      page.save(
        { enrollments: page.ledger.enrollments, charges },
        { payments: [{ id: randomUUID(), receiptIds }] },
      ),
      { code: "BAD_REQUEST", message: /pagamentos separados/u },
    );
  });
});
