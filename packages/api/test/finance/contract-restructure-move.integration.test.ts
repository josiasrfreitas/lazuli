import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import { createMonthlyContractInputSchema } from "@lazuli/validators";
import {
  now,
  owed,
  pay,
  reason,
  receive,
  renewal,
  scenario,
} from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

const month = (index: number): string => String(index + 1).padStart(2, "0");
const twelve = Array.from({ length: 12 }, (_unused, index): [string, number] => [
  `2026-${month(index)}-10`,
  50_000,
]);
const fullYear: [string, string] = ["2026-01-01", "2026-12-31"];

void test("changing only the dates keeps R$ 500 and R$ 300 apart and keeps both installments", async () => {
  await scenario(
    {
      lines: [
        ["2026-03-10", 50_000],
        ["2026-04-10", 30_000],
      ],
      term: fullYear,
    },
    async (scene) => {
      const [first, second] = scene.ids as [string, string];
      const preview = await scene.confirm([
        { type: "MOVE", installmentId: first, dueDate: "2026-03-25" },
        { type: "MOVE", installmentId: second, dueDate: "2026-04-25" },
      ]);
      assert.equal(preview.orders[0]!.beforeCents, 80_000);
      assert.equal(preview.orders[0]!.afterCents, 80_000);
      assert.deepEqual(await scene.schedule(), [
        [1, "2026-03-25", 50_000],
        [2, "2026-04-25", 30_000],
      ]);
      const kept = await scene.tx.installment.findMany({ where: { orderId: scene.orderId } });
      assert.deepEqual(kept.map((row) => row.id).toSorted(), scene.ids.toSorted());
      const order = await scene.tx.order.findUniqueOrThrow({ where: { id: scene.orderId } });
      assert.equal(order.dueDay, 25);
    },
  );
});

void test("an amount may raise or lower the total, by the difference shown", async () => {
  await scenario(
    {
      lines: [
        ["2026-03-10", 50_000],
        ["2026-04-10", 30_000],
      ],
      term: fullYear,
    },
    async (scene) => {
      const [first, second] = scene.ids as [string, string];
      const up = await scene.preview([
        { type: "MOVE", installmentId: first, dueDate: "2026-03-10", amountCents: 60_000 },
      ]);
      assert.deepEqual([up.orders[0]!.beforeCents, up.orders[0]!.afterCents], [80_000, 90_000]);
      const down = await scene.confirm([
        { type: "MOVE", installmentId: second, dueDate: "2026-04-10", amountCents: 25_050 },
      ]);
      assert.deepEqual([down.orders[0]!.beforeCents, down.orders[0]!.afterCents], [80_000, 75_050]);
      const order = await scene.tx.order.findUniqueOrThrow({ where: { id: scene.orderId } });
      assert.equal(order.principalAmountCents, 75_050);
      const redistributed = await scene.preview([
        {
          type: "REDISTRIBUTE",
          installmentIds: [first],
          schedule: [
            { dueDate: "2026-03-10", amountCents: 20_000 },
            { dueDate: "2026-05-10", amountCents: 20_000 },
          ],
        },
      ]);
      assert.equal(redistributed.orders[0]!.afterCents, 65_050);
    },
  );
});

void test("the schedule and the preview share the principal and show R$ 10 of interest apart", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const id = scene.ids[0]!;
      const { rows } = await scene.service.contractRestructureSchedule(scene.contractId, now);
      // 30 days late at 2% a month over R$ 500,00.
      assert.equal(rows[0]!.openPrincipalCents, 50_000);
      assert.equal(rows[0]!.chargesCents, 1_000);
      const preview = await scene.confirm([
        { type: "MOVE", installmentId: id, dueDate: "2026-03-01", amountCents: 50_000 },
      ]);
      assert.equal(preview.orders[0]!.afterCents, 50_000);
      assert.equal(preview.orders[0]!.moved[0]!.chargesCents, 1_000);
      assert.equal(preview.orders[0]!.moved[0]!.resultingChargesCents, 0);
      const posted = await scene.service.contractRestructureSchedule(scene.contractId, now);
      assert.equal(posted.rows[0]!.openPrincipalCents, 50_000);
      assert.equal(posted.rows[0]!.chargesCents, 0);
      assert.deepEqual(await scene.schedule(), [[1, "2026-03-01", 50_000]]);
      // Nothing accrues before the new date; 30 days after it, R$ 10,00.
      assert.deepEqual(await owed(scene, { id, on: "2026-03-01" }), {
        principal: 50_000,
        charges: 0,
      });
      assert.deepEqual(await owed(scene, { id, on: "2026-03-31" }), {
        principal: 50_000,
        charges: 1_000,
      });
      assert.equal(await scene.tx.installmentAgreement.count({ where: { installmentId: id } }), 0);
    },
  );
});

void test("lowering an installment with interest charges it over the new amount", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const id = scene.ids[0]!;
      await scene.confirm([
        { type: "MOVE", installmentId: id, dueDate: "2025-12-31", amountCents: 40_000 },
      ]);
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
        principal: 40_000,
        charges: 800,
      });
    },
  );
});

void test("an untouched overdue date corrected in the past recalculates its interest openly", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const preview = await scene.confirm([
        { type: "MOVE", installmentId: scene.ids[0]!, dueDate: "2026-01-15" },
      ]);
      const moved = preview.orders[0]!.moved[0]!;
      assert.deepEqual([moved.chargesCents, moved.resultingChargesCents], [1_000, 500]);
      assert.deepEqual(preview.warnings, [
        { code: "PAST_DUE_DATE", sequenceNumber: 1, dueDate: "2026-01-15" },
        {
          code: "CHARGES_CHANGED",
          beforeCents: 1_000,
          afterCents: 500,
          sequenceNumber: 1,
          dueDate: "2026-01-15",
        },
      ]);
      const after = await owed(scene, { id: scene.ids[0]!, on: "2026-01-30" });
      assert.deepEqual(after, { principal: 50_000, charges: 500 });
    },
  );
});

void test("moving the 12th of 12 to the front renumbers 1 to 12 and records the old numbers", async () => {
  await scenario({ lines: twelve, term: fullYear }, async (scene) => {
    const last = scene.ids[11]!;
    const preview = await scene.confirm([
      { type: "MOVE", installmentId: last, dueDate: "2026-02-20" },
    ]);
    const moved = preview.orders[0]!.moved[0]!;
    assert.deepEqual([moved.sequenceNumber, moved.resultingSequenceNumber], [12, 3]);
    assert.deepEqual(preview.orders[0]!.renumbered.slice(0, 2), [
      { installmentId: last, from: 12, to: 3 },
      { installmentId: scene.ids[2]!, from: 3, to: 4 },
    ]);
    assert.equal(preview.orders[0]!.renumbered.length, 10);
    const rows = await scene.tx.installment.findMany({
      where: { orderId: scene.orderId, deletedAt: null },
      orderBy: { dueDate: "asc" },
    });
    assert.deepEqual(
      rows.map((row) => row.sequenceNumber),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    );
    assert.equal(rows[2]!.id, last);
  });
});

void test("splitting one of 12 adds the 13th of 13 without a gap", async () => {
  await scenario({ lines: twelve, term: fullYear }, async (scene) => {
    const { orderId, ids } = scene;
    await scene.confirm([
      { type: "REMOVE", installmentId: ids[0]! },
      { type: "ADD", orderId, dueDate: "2026-06-20", amountCents: 25_000 },
      { type: "ADD", orderId, dueDate: "2027-01-10", amountCents: 25_000 },
    ]);
    const schedule = await scene.schedule();
    assert.equal(schedule.length, 13);
    assert.deepEqual(schedule[5], [6, "2026-06-20", 25_000]);
    assert.deepEqual(schedule[12], [13, "2027-01-10", 25_000]);
    // Thirteen installments no longer fit a twelve-month renewal, so the prefill stays at twelve.
    const terms = await renewal(scene);
    assert.equal(terms.installmentCount, 12);
  });
});

const overdue = {
  lines: [["2025-12-31", 50_000]] as [string, number][],
  interestPct: 2,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};

void test("one step or two leave the same R$ 500 with the same interest", async () => {
  for (const dates of [["2026-01-15"], ["2026-03-01", "2026-01-15"]])
    await scenario(overdue, async (scene) => {
      const id = scene.ids[0]!;
      for (const dueDate of dates)
        await scene.confirm([{ type: "MOVE", installmentId: id, dueDate }]);
      // Fifteen days late at 2% a month over R$ 500,00, whatever the way there.
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
        principal: 50_000,
        charges: 500,
      });
    });
});

void test("a partly paid installment moves to a past date and replays its payment", async () => {
  await scenario(overdue, async (scene) => {
    const id = scene.ids[0]!;
    await pay(scene, { id, date: "2026-01-05", cents: 20_000 });
    const move = { type: "MOVE" as const, installmentId: id };
    await assert.rejects(
      scene.preview([{ ...move, dueDate: "2026-03-01", amountCents: 10_000 }]),
      /só pode mudar de data/,
    );
    const preview = await scene.confirm([{ ...move, dueDate: "2026-01-15" }]);
    const [order] = preview.orders;
    assert.deepEqual([order!.beforeCents, order!.afterCents], [50_000, 50_000]);
    // Before: R$ 1,67 paid by 05/01 and R$ 5,02 since then over R$ 301,67. After: 15 days over R$ 300.
    const moved = order!.moved[0]!;
    assert.deepEqual([moved.amountCents, moved.chargesCents], [30_167, 502]);
    assert.deepEqual([moved.resultingAmountCents, moved.resultingChargesCents], [30_000, 300]);
    assert.deepEqual(
      preview.warnings.map((row) => row.code),
      ["PAST_DUE_DATE", "CHARGES_CHANGED", "HAS_PAYMENTS"],
    );
    assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
      principal: 30_000,
      charges: 300,
    });
    assert.equal(await scene.tx.installmentAgreement.count({ where: { installmentId: id } }), 0);
    await assert.rejects(scene.preview([{ type: "REMOVE", installmentId: id }]), /com pagamento/);
  });
});

void test("interest posted by a payment follows the date there and back", async () => {
  await scenario(overdue, async (scene) => {
    const id = scene.ids[0]!;
    // Five days late: the payment posts R$ 1,67 of interest.
    await receive(scene, { id, date: "2026-01-05", cents: 20_000 });
    const away = await scene.confirm([{ type: "MOVE", installmentId: id, dueDate: "2026-03-01" }]);
    const { code, ...posted } = away.warnings.find((row) => row.code === "POSTED_INTEREST")!;
    assert.equal(code, "POSTED_INTEREST");
    assert.deepEqual(posted, {
      beforeCents: 167,
      afterCents: 0,
      sequenceNumber: 1,
      dueDate: "2026-03-01",
    });
    assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
      principal: 30_000,
      charges: 0,
    });
    await scene.confirm([{ type: "MOVE", installmentId: id, dueDate: "2025-12-31" }]);
    assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
      principal: 30_167,
      charges: 502,
    });
  });
});

void test("interest taken back by a backdated payment is not mistaken for forgiveness", async () => {
  await scenario(overdue, async (scene) => {
    const id = scene.ids[0]!;
    await receive(scene, { id, date: "2026-01-30", cents: 20_000 });
    await receive(scene, { id, date: "2026-01-02", cents: 25_000 });
    await scene.confirm([{ type: "MOVE", installmentId: id, dueDate: "2026-03-01" }]);
    // Nothing is late any more: R$ 500,00 less R$ 450,00.
    assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), { principal: 5_000, charges: 0 });
  });
});

void test("forgiven interest does not hide the interest of the new date", async () => {
  await scenario(overdue, async (scene) => {
    const id = scene.ids[0]!;
    // Twenty days late: R$ 6,67 is forgiven and R$ 200,00 goes to the principal.
    await receive(scene, {
      id,
      date: "2026-01-20",
      cents: 20_000,
      charges: { forgiveCharges: true },
    });
    await scene.confirm([{ type: "MOVE", installmentId: id, dueDate: "2026-01-25" }]);
    // Five days at 2% a month over the R$ 300,00 left.
    assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
      principal: 30_000,
      charges: 100,
    });
  });
});

void test("a settled installment moves without debt or credit", async () => {
  for (const dueDate of ["2026-01-15", "2025-12-20", "2026-03-01"])
    await scenario(overdue, async (scene) => {
      const id = scene.ids[0]!;
      const { amountCents } = await receive(scene, { id, date: "2026-01-05" });
      assert.equal(amountCents, 50_167);
      const preview = await scene.confirm([{ type: "MOVE", installmentId: id, dueDate }]);
      assert.deepEqual(
        preview.warnings.map((row) => row.code).filter((code) => code !== "OUTSIDE_TERM"),
        ["HAS_PAYMENTS"],
      );
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), { principal: 0, charges: 0 });
      const { _sum } = await scene.tx.installmentAdjustment.aggregate({
        where: { installmentId: id, deletedAt: null },
        _sum: { amountCents: true },
      });
      assert.equal(_sum.amountCents, 167);
    });
});

void test("a negotiated due date is changed only where it was negotiated", async () => {
  await scenario(overdue, async (scene) => {
    const id = scene.ids[0]!;
    const actor = await scene.tx.user.findFirstOrThrow({ where: { name: "Remanejamento" } });
    await scene.tx.installmentAgreement.create({
      data: {
        installmentId: id,
        commandId: randomUUID(),
        commandFingerprint: "fixture",
        effectiveDate: new Date("2026-01-10"),
        previousDueDate: new Date("2025-12-31"),
        newDueDate: new Date("2026-02-10"),
        previousChargesCents: 0,
        reductionCents: 0,
        previousBalanceCents: 50_000,
        reason,
        actorId: actor.id,
        actorName: actor.name,
      },
    });
    await assert.rejects(
      scene.preview([{ type: "MOVE", installmentId: id, dueDate: "2026-03-01" }]),
      /tem negociação registrada/,
    );
    // Waived, it can no longer be negotiated, and nothing is worked out from its date.
    await scene.tx.installment.update({
      where: { id },
      data: { waivedAt: now, waivedReason: reason },
    });
    await scene.confirm([{ type: "MOVE", installmentId: id, dueDate: "2026-03-01" }]);
    const row = await scene.tx.installment.findUniqueOrThrow({ where: { id } });
    assert.deepEqual([row.dueDate, row.waivedAt], [new Date("2026-03-01"), now]);
  });
});

void test("a waived installment changes date, stays waived and cannot change amount", async () => {
  await scenario({ lines: [["2026-03-10", 50_000]], term: fullYear }, async (scene) => {
    const id = scene.ids[0]!;
    await scene.tx.installment.update({
      where: { id },
      data: { waivedAt: now, waivedReason: reason },
    });
    const move = { type: "MOVE" as const, installmentId: id, dueDate: "2027-02-10" };
    await assert.rejects(scene.preview([{ ...move, amountCents: 100 }]), /só pode mudar de data/);
    const preview = await scene.confirm([move]);
    assert.deepEqual(preview.warnings, [
      { code: "OUTSIDE_TERM", sequenceNumber: 1, dueDate: "2027-02-10" },
      { code: "WAIVED", sequenceNumber: 1, dueDate: "2027-02-10" },
    ]);
    const row = await scene.tx.installment.findUniqueOrThrow({ where: { id } });
    assert.deepEqual(row.dueDate, new Date("2027-02-10"));
    assert.deepEqual(row.waivedAt, now);
  });
});

void test("extending a year by three months leaves a renewal the contract form accepts", async () => {
  await scenario({ lines: twelve, term: ["2026-01-01", "2027-01-01"] }, async (scene) => {
    const { orderId } = scene;
    await scene.confirm(
      ["2027-01-10", "2027-02-10", "2027-03-10"].map((dueDate) => ({
        type: "ADD" as const,
        orderId,
        dueDate,
        amountCents: 50_000,
      })),
      "2027-04-01",
    );
    const terms = await renewal(scene);
    assert.equal(terms.durationMonths, 15);
    assert.equal(terms.installmentCount, 15);
    assert.equal(terms.dueDay, 10);
    const prefilled = createMonthlyContractInputSchema.safeParse({
      commandId: randomUUID(),
      studentId: randomUUID(),
      payerId: randomUUID(),
      renewedFromId: scene.contractId,
      agreedOn: "2027-04-01",
      startsOn: "2027-04-02",
      firstDueDate: "2027-04-10",
      endsOn: "2028-07-02",
      durationMonths: terms.durationMonths,
      installmentCount: terms.installmentCount,
      monthlyAmountCents: 50_000,
    });
    assert.deepEqual(prefilled.error?.issues ?? [], []);
    await scene.confirm([], "2027-05-01");
    const again = await renewal(scene);
    assert.equal(again.durationMonths, 16);
  });
});

void test("refuses a move that changes nothing or repeats an installment", async () => {
  await scenario({ lines: [["2026-03-10", 50_000]], term: fullYear }, async (scene) => {
    const move = { type: "MOVE" as const, installmentId: scene.ids[0]!, dueDate: "2026-03-10" };
    await assert.rejects(scene.preview([move]), /Altere a data ou o valor/);
    const moved = { ...move, dueDate: "2026-03-11" };
    await assert.rejects(scene.preview([moved, moved]), /repetida/);
  });
});

void test("an emptied contract still names the order that receives new installments", async () => {
  await scenario({ lines: [["2026-03-10", 50_000]], term: fullYear }, async (scene) => {
    await scene.confirm([{ type: "REMOVE", installmentId: scene.ids[0]! }]);
    const { rows, orderId } = await scene.service.contractRestructureSchedule(
      scene.contractId,
      now,
    );
    assert.deepEqual([rows, orderId], [[], scene.orderId]);
    await scene.confirm([
      { type: "ADD", orderId: orderId!, dueDate: "2026-04-10", amountCents: 45_000 },
    ]);
    assert.deepEqual(await scene.schedule(), [[1, "2026-04-10", 45_000]]);
  });
});

void test("the schedule keeps the agreed amount beside what the punctuality discount left", async () => {
  const lines: [string, number][] = [
    ["2026-02-10", 25_000],
    ["2026-03-10", 25_000],
  ];
  await scenario({ lines, term: fullYear }, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { punctualityDiscountPct: 10 },
    });
    await receive(scene, { id: scene.ids[0]!, date: "2026-01-30" });
    const schedule = await scene.service.contractRestructureSchedule(scene.contractId, now);
    assert.deepEqual(
      schedule.rows.map((row) => [
        row.nominalCents,
        row.paidCents,
        row.openPrincipalCents,
        row.kept,
      ]),
      [
        [25_000, 22_500, 0, "PAID"],
        [25_000, 0, 25_000, null],
      ],
    );
    assert.equal(schedule.endsOn, fullYear[1]);
  });
});
