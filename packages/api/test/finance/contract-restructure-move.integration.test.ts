import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { createCaller } from "@lazuli/api";
import { db, type TransactionClient } from "@lazuli/db";
import {
  createMonthlyContractInputSchema,
  type ContractRestructurePreview,
} from "@lazuli/validators";
import { finance, type FinanceModule } from "../../src/finance/index.js";
import { ADMIN, contextFor } from "../support/finance-test-support.js";
import { restructureFixture, scheduleFixture } from "../support/restructure-fixture.js";

const now = new Date("2026-01-30T12:00:00Z");
const reason = "Revisão solicitada pelo responsável";
const actorName = "Remanejamento";
type Operations = ContractRestructurePreview["operations"];
type Preview = Awaited<ReturnType<FinanceModule["previewContractRestructure"]>>;
type Scene = {
  tx: TransactionClient;
  service: FinanceModule;
  contractId: string;
  orderId: string;
  payerId: string;
  ids: string[];
  preview: (operations: Operations, extendEndsOn?: string) => Promise<Preview>;
  confirm: (operations: Operations, extendEndsOn?: string) => Promise<Preview>;
  schedule: () => Promise<[number, string, number][]>;
};
void after(() => db.$disconnect());

/** Runs against a rolled-back contract whose tuition has exactly the given installments. */
async function scenario(
  input: { lines: [string, number][]; interestPct?: number; term?: [string, string] },
  work: (scene: Scene) => Promise<void>,
): Promise<void> {
  const sentinel = new Error("rollback");
  await assert.rejects(
    db.$transaction(
      async (tx) => {
        const user = await tx.user.create({
          data: {
            id: randomUUID(),
            email: `${randomUUID()}@example.org`,
            name: actorName,
            role: "ADMIN",
            isEnabled: true,
          },
        });
        const fixture = await restructureFixture(tx);
        const ids = await scheduleFixture(tx, { ...fixture, ...input });
        const service = finance(tx, user.id);
        const { contractId, orderId, payerId } = fixture;
        const actor = { staffUserId: user.id, actorName, now };
        const values = (
          operations: Operations,
          extendEndsOn?: string,
        ): ContractRestructurePreview => ({
          contractId,
          operations,
          ...(extendEndsOn && { extendEndsOn }),
        });
        const preview: Scene["preview"] = (operations, extendEndsOn) =>
          service.previewContractRestructure({
            ...actor,
            values: values(operations, extendEndsOn),
          });
        await work({
          tx,
          service,
          contractId,
          orderId,
          payerId,
          ids,
          preview,
          confirm: async (operations, extendEndsOn) => {
            const plan = await preview(operations, extendEndsOn);
            await service.confirmContractRestructure({
              ...actor,
              values: {
                ...values(operations, extendEndsOn),
                version: plan.version,
                commandId: randomUUID(),
                reason,
              },
            });
            return plan;
          },
          schedule: async () => {
            const { rows } = await service.contractInstallments({ orderId, now });
            return rows.map((row) => [row.sequenceNumber, row.dueDate, row.expectedAmountCents]);
          },
        });
        throw sentinel;
      },
      { timeout: 30_000 },
    ),
    (error) => error === sentinel,
  );
}

async function pay(
  scene: Scene,
  input: { id: string; date: string; cents: number },
): Promise<void> {
  await scene.tx.paymentEntry.create({
    data: {
      payerId: scene.payerId,
      date: new Date(input.date),
      method: "PIX",
      amountCents: input.cents,
      allocations: { create: { installmentId: input.id, amountCents: input.cents } },
    },
  });
}

/** Open principal and charges as staff would read them on a later day. */
async function owed(
  scene: Scene,
  input: { id: string; on: string },
): Promise<{ principal: number; charges: number }> {
  const later = new Date(`${input.on}T15:00:00Z`);
  const { rows } = await scene.service.contractRestructureSchedule(scene.contractId, later);
  const row = rows.find((line) => line.installmentId === input.id)!;
  return { principal: row.openPrincipalCents, charges: row.chargesCents };
}

type Renewal = Awaited<ReturnType<ReturnType<typeof createCaller>["finance"]["renewalTerms"]>>;
async function renewal({ tx, contractId }: Scene): Promise<Renewal> {
  const caller = createCaller({ ...contextFor(ADMIN, now), db: tx as typeof tx & typeof db });
  return caller.finance.renewalTerms({ contractId });
}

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
      assert.equal(preview.orders[0]!.moved[0]!.resultingChargesCents, 1_000);
      const posted = await scene.service.contractRestructureSchedule(scene.contractId, now);
      assert.equal(posted.rows[0]!.openPrincipalCents, 50_000);
      assert.equal(posted.rows[0]!.chargesCents, 1_000);
      assert.deepEqual(await scene.schedule(), [[1, "2026-03-01", 51_000]]);
      // Nothing accrues before the new date; 30 days after it, another R$ 10,00.
      assert.deepEqual(await owed(scene, { id, on: "2026-03-01" }), {
        principal: 50_000,
        charges: 1_000,
      });
      assert.deepEqual(await owed(scene, { id, on: "2026-03-31" }), {
        principal: 50_000,
        charges: 2_000,
      });
    },
  );
});

void test("lowering an installment with interest keeps the interest and reduces the principal", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const id = scene.ids[0]!;
      await scene.confirm([
        { type: "MOVE", installmentId: id, dueDate: "2025-12-31", amountCents: 40_000 },
      ]);
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
        principal: 40_000,
        charges: 1_000,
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
        { code: "CHARGES_CHANGED", sequenceNumber: 1, dueDate: "2026-01-15" },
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

void test("a partly paid installment changes date with its ledger intact but not amount", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const id = scene.ids[0]!;
      await pay(scene, { id, date: "2025-12-31", cents: 20_000 });
      const move = { type: "MOVE" as const, installmentId: id };
      await assert.rejects(
        scene.preview([{ ...move, dueDate: "2026-03-01", amountCents: 10_000 }]),
        /só pode mudar de data/,
      );
      await assert.rejects(scene.preview([{ ...move, dueDate: "2026-01-15" }]), /posterior a hoje/);
      const preview = await scene.confirm([{ ...move, dueDate: "2026-03-01" }]);
      assert.equal(preview.orders[0]!.beforeCents, 50_000);
      assert.equal(preview.orders[0]!.afterCents, 50_000);
      assert.deepEqual(
        preview.warnings.map((row) => row.code),
        ["HAS_PAYMENTS"],
      );
      // R$ 300,00 open for 30 days at 2% is R$ 6,00, booked before the date moves.
      assert.deepEqual(await owed(scene, { id, on: "2026-03-01" }), {
        principal: 30_000,
        charges: 600,
      });
      const agreement = await scene.tx.installmentAgreement.findFirstOrThrow({
        where: { installmentId: id },
      });
      assert.deepEqual(agreement.previousDueDate, new Date("2025-12-31"));
      assert.equal(agreement.reductionCents, 0);
      // A second move must replace the date the settlement reads from the agreement.
      await scene.confirm([{ ...move, dueDate: "2026-04-01" }]);
      assert.deepEqual(await owed(scene, { id, on: "2026-04-01" }), {
        principal: 30_000,
        charges: 600,
      });
      await assert.rejects(scene.preview([{ type: "REMOVE", installmentId: id }]), /com pagamento/);
    },
  );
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
