import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import {
  now,
  owed,
  reason,
  receive,
  renewal,
  scenario,
  type Scene,
} from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

const six: [string, number][] = [
  ["2026-02-10", 50_000],
  ["2026-03-10", 50_000],
  ["2026-04-10", 50_000],
  ["2026-05-10", 50_000],
  ["2026-06-10", 50_000],
  ["2026-07-10", 50_000],
];
const term: [string, string] = ["2026-01-15", "2026-07-15"];

/** "3 de 6 · data" as receivables, the student's finance and the receipt read it. */
async function shown({ tx, service, contractId, orderId }: Scene): Promise<string[]> {
  const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  const list = await service.installments({ studentId, view: "all", page: 1, pageSize: 25 }, now);
  assert.ok("rows" in list);
  const label = (row: (typeof list.rows)[number]): string =>
    `${row.sequenceNumber} de ${row.scheduleTotal} · ${row.dueDate}`;
  const receivables = list.rows.map((row) => label(row)).toSorted();
  const { rows } = await service.contractInstallments({ orderId, now });
  assert.deepEqual(
    rows.map((row) => `${row.sequenceNumber} de ${rows.length} · ${row.dueDate}`),
    receivables,
  );
  return receivables;
}

void test("replacing six installments one month later still reads 1 to 6 of 6", async () => {
  await scenario({ lines: six, term }, async (scene) => {
    await scene.confirm(
      [
        {
          type: "REDISTRIBUTE",
          installmentIds: scene.ids,
          schedule: [...six.slice(1).map(([dueDate]) => dueDate), "2026-08-10"].map((dueDate) => ({
            dueDate,
            amountCents: 50_000,
          })),
        },
      ],
      "2026-08-15",
    );
    assert.deepEqual(await shown(scene), [
      "1 de 6 · 2026-03-10",
      "2 de 6 · 2026-04-10",
      "3 de 6 · 2026-05-10",
      "4 de 6 · 2026-06-10",
      "5 de 6 · 2026-07-10",
      "6 de 6 · 2026-08-10",
    ]);
  });
});

void test("shifting all six keeps the installments, stretches the term and is undone whole", async () => {
  await scenario({ lines: six, term }, async (scene) => {
    const { tx, contractId, ids, service } = scene;
    const before = await shown(scene);
    const shift = { type: "SHIFT" as const, installmentId: ids[0]!, months: 1 };
    const preview = await scene.preview([shift]);
    assert.equal(preview.shift?.movedCount, 6);
    assert.deepEqual([preview.endsOn, preview.resultingEndsOn], ["2026-07-15", "2026-08-10"]);
    assert.deepEqual(preview.warnings, []);
    const id = await scene.edit(shift);
    assert.deepEqual(await shown(scene), [
      "1 de 6 · 2026-03-10",
      "2 de 6 · 2026-04-10",
      "3 de 6 · 2026-05-10",
      "4 de 6 · 2026-06-10",
      "5 de 6 · 2026-07-10",
      "6 de 6 · 2026-08-10",
    ]);
    const [entry] = await service.contractRestructureHistory(contractId);
    assert.equal(entry!.reason, "6 parcelas a partir da 1: 1 mês depois");
    assert.match(entry!.changes!, /Término do contrato de 15\/07\/2026 para 10\/08\/2026$/);
    // Six months are still six months: only later. A renewal must not charge a seventh.
    const terms = await renewal(scene);
    assert.deepEqual(
      [terms.durationMonths, terms.installmentCount, terms.dueDay, terms.endsOn],
      [6, 6, 10, "2026-08-10"],
    );
    const active = await tx.installment.findMany({ where: { orderId: scene.orderId } });
    assert.deepEqual(active.map((row) => row.id).toSorted(), ids.toSorted());
    await scene.undo(id);
    assert.deepEqual(await shown(scene), before);
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    assert.deepEqual(contract.endsOn, new Date("2026-07-15"));
  });
});

void test("a paid first installment stays put, keeps its number and its receipt", async () => {
  await scenario({ lines: six, term }, async (scene) => {
    const { service, ids } = scene;
    const payment = await receive(scene, { id: ids[0]!, date: "2026-01-30" });
    await assert.rejects(
      scene.preview([{ type: "SHIFT", installmentId: ids[0]!, months: 1 }]),
      /Comece por uma parcela em aberto/,
    );
    const id = await scene.edit({ type: "SHIFT", installmentId: ids[1]!, months: 1 });
    const after = await shown(scene);
    assert.deepEqual(after, [
      "1 de 6 · 2026-02-10",
      "2 de 6 · 2026-04-10",
      "3 de 6 · 2026-05-10",
      "4 de 6 · 2026-06-10",
      "5 de 6 · 2026-07-10",
      "6 de 6 · 2026-08-10",
    ]);
    const receipt = await service.paymentReversalOptions(payment.id);
    assert.deepEqual(
      receipt.allocations.map((row) => [row.sequenceNumber, row.dueDate]),
      [[1, "2026-02-10"]],
    );
    await scene.undo(id);
    const restored = await shown(scene);
    assert.equal(restored[1], "2 de 6 · 2026-03-10");
    assert.deepEqual(await owed(scene, { id: ids[0]!, on: "2026-01-30" }), {
      principal: 0,
      charges: 0,
    });
  });
});

void test("a later paid installment is skipped and named", async () => {
  await scenario({ lines: six, term }, async (scene) => {
    const { ids } = scene;
    await receive(scene, { id: ids[2]!, date: "2026-01-30" });
    const preview = await scene.confirm([
      { type: "SHIFT", installmentId: ids[1]!, months: 0, dueDay: 25 },
    ]);
    assert.equal(preview.shift?.movedCount, 4);
    assert.deepEqual(preview.shift.kept, [
      { sequenceNumber: 3, dueDate: "2026-04-10", reason: "PAID" },
    ]);
    assert.deepEqual(await shown(scene), [
      "1 de 6 · 2026-02-10",
      "2 de 6 · 2026-03-25",
      "3 de 6 · 2026-04-10",
      "4 de 6 · 2026-05-25",
      "5 de 6 · 2026-06-25",
      "6 de 6 · 2026-07-25",
    ]);
    const order = await scene.tx.order.findUniqueOrThrow({ where: { id: scene.orderId } });
    assert.equal(order.dueDay, 25);
  });
});

void test("month ends never drift, even one month at a time", async () => {
  const lines: [string, number][] = [
    ["2026-01-31", 50_000],
    ["2026-02-28", 50_000],
    ["2026-03-31", 50_000],
    ["2026-04-30", 50_000],
  ];
  await scenario({ lines, term: ["2026-01-01", "2026-05-01"] }, async (scene) => {
    const { tx, orderId, ids } = scene;
    await tx.order.update({ where: { id: orderId }, data: { dueDay: 31 } });
    const shift = { type: "SHIFT" as const, installmentId: ids[0]!, months: 1 };
    const dates = async (): Promise<string[]> => {
      const schedule = await scene.schedule();
      return schedule.map(([, dueDate]) => dueDate);
    };
    await scene.confirm([shift]);
    assert.deepEqual(await dates(), ["2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]);
    await scene.confirm([shift]);
    assert.deepEqual(await dates(), ["2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30"]);
    await scene.confirm([{ ...shift, months: -2 }]);
    assert.deepEqual(
      await dates(),
      lines.map(([dueDate]) => dueDate),
    );
  });
});

void test("a renewed contract shifts with a warning instead of running into its renewal", async () => {
  await scenario({ lines: six, term }, async (scene) => {
    const { tx, contractId, ids } = scene;
    const { studentId, payerId } = await tx.contract.findUniqueOrThrow({
      where: { id: contractId },
    });
    await tx.contract.create({
      data: { studentId, payerId, renewedFromId: contractId, startsOn: new Date("2026-07-16") },
    });
    const preview = await scene.confirm([{ type: "SHIFT", installmentId: ids[0]!, months: 1 }]);
    assert.equal(preview.resultingEndsOn, "2026-07-15");
    assert.deepEqual(preview.warnings, [
      { code: "OUTSIDE_TERM", sequenceNumber: 6, dueDate: "2026-08-10" },
    ]);
  });
});

void test("waived installments follow the sequence", async () => {
  await scenario({ lines: six.slice(0, 3), term }, async (scene) => {
    const [first, second] = scene.ids as [string, string];
    await scene.tx.installment.update({
      where: { id: second },
      data: { waivedAt: now, waivedReason: reason },
    });
    const { shift } = await scene.confirm([{ type: "SHIFT", installmentId: first, months: 1 }]);
    assert.equal(shift?.movedCount, 3);
    const row = await scene.tx.installment.findUniqueOrThrow({ where: { id: second } });
    assert.deepEqual([row.dueDate, row.sequenceNumber], [new Date("2026-04-10"), 2]);
  });
});
