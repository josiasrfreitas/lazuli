import assert from "node:assert/strict";
import { it } from "node:test";
import {
  addLine,
  inOrder,
  moveDue,
  postponeOpen,
  resultingEnd,
  scheduleInput,
  scheduleSummary,
  scheduleTotal,
  startSchedule,
  type ScheduleRow,
} from "../../src/features/students/profile/contract-schedule-model.js";

const ORDER = "00000000-0000-4000-8000-0000000000a1";
const key = (number: number): string => `00000000-0000-4000-8000-00000000000${number}`;

function row(sequenceNumber: number, patch: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    installmentId: key(sequenceNumber),
    orderId: ORDER,
    sequenceNumber,
    dueDate: `2026-0${sequenceNumber}-05`,
    amountCents: 25_000,
    openPrincipalCents: 25_000,
    chargesCents: 0,
    paidCents: 0,
    waived: false,
    ...patch,
  };
}
const paid = row(1, { openPrincipalCents: 0, paidCents: 25_000 });
const source = {
  rows: [paid, row(2), row(3), row(4)],
  orderId: ORDER,
  endsOn: "2026-04-30",
};
const dues = (lines: ReturnType<typeof startSchedule>): string[] =>
  inOrder(lines).map((line) => line.dueDate);

void it("moves every later open installment and stretches the contract by the same month", () => {
  const lines = moveDue(startSchedule(source.rows), { key: key(2), dueDate: "2026-03-05" });
  assert.deepEqual(dues(lines), ["2026-01-05", "2026-03-05", "2026-04-05", "2026-05-05"]);
  assert.equal(resultingEnd(lines, source), "2026-05-30");
  assert.equal(
    scheduleSummary(lines, source),
    "3 parcelas passam para o mês seguinte; o contrato vai até 30/05/2026.",
  );
  assert.deepEqual(scheduleInput(lines, source), {
    operations: [
      { type: "MOVE", installmentId: key(2), dueDate: "2026-03-05" },
      { type: "MOVE", installmentId: key(3), dueDate: "2026-04-05" },
      { type: "MOVE", installmentId: key(4), dueDate: "2026-05-05" },
    ],
    extendEndsOn: "2026-05-30",
  });
});

void it("keeps the others and the term when only one moves", () => {
  const lines = moveDue(startSchedule(source.rows), {
    key: key(2),
    dueDate: "2026-02-20",
    onlyThis: true,
  });
  assert.deepEqual(dues(lines), ["2026-01-05", "2026-02-20", "2026-03-05", "2026-04-05"]);
  assert.equal(
    scheduleSummary(lines, source),
    "1 parcela passa de 05/02/2026 para 20/02/2026; o contrato continua até 30/04/2026.",
  );
  assert.equal(scheduleInput(lines, source).extendEndsOn, undefined);
});

void it("postpones what is open, never what was paid or waived", () => {
  const rows = [paid, row(2), row(3, { waived: true }), row(4)];
  const lines = postponeOpen(startSchedule(rows));
  assert.deepEqual(
    lines.map((line) => line.dueDate),
    ["2026-01-05", "2026-03-05", "2026-03-05", "2026-05-05"],
  );
});

void it("takes day 31 through a short month and back", () => {
  const rows = [
    row(1, { dueDate: "2026-01-31" }),
    row(2, { dueDate: "2026-02-28" }),
    row(3, { dueDate: "2026-03-31" }),
  ];
  assert.deepEqual(dues(postponeOpen(startSchedule(rows))), [
    "2026-02-28",
    "2026-03-31",
    "2026-04-30",
  ]);
});

void it("sends a new day of the month to the whole sequence", () => {
  const lines = moveDue(startSchedule(source.rows), { key: key(2), dueDate: "2026-02-10" });
  assert.deepEqual(dues(lines), ["2026-01-05", "2026-02-10", "2026-03-10", "2026-04-10"]);
  // The last one still falls inside the term, so the contract keeps its end.
  assert.equal(resultingEnd(lines, source), "2026-04-30");
});

void it("asks for amounts, new and removed installments without touching the paid one", () => {
  const [first, second, third] = startSchedule(source.rows);
  const lines = addLine([first!, { ...second!, cents: 23_000 }, third!], "2026-02-01");
  assert.deepEqual(scheduleInput(lines, source).operations, [
    { type: "MOVE", installmentId: key(2), amountCents: 23_000 },
    { type: "ADD", orderId: ORDER, dueDate: "2026-04-05", amountCents: 25_000 },
    { type: "REMOVE", installmentId: key(4) },
  ]);
  assert.deepEqual(scheduleTotal(lines, source), { beforeCents: 100_000, afterCents: 98_000 });
  assert.equal(
    scheduleSummary(lines, source),
    "1 parcela muda de valor; 1 parcela nova; 1 parcela excluída.",
  );
});

void it("says and asks nothing for an untouched contract", () => {
  const lines = startSchedule(source.rows);
  assert.equal(scheduleSummary(lines, source), "");
  assert.deepEqual(scheduleInput(lines, source), { operations: [] });
});
