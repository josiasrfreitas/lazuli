import assert from "node:assert/strict";
import { it } from "node:test";
import {
  addLine,
  inOrder,
  moveDue,
  postponeOpen,
  rebaseSchedule,
  remakeOpen,
  resultingEnd,
  sameSchedule,
  scheduleInput,
  scheduleShift,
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
    nominalCents: 25_000,
    openPrincipalCents: 25_000,
    chargesCents: 0,
    paidCents: 0,
    waived: false,
    kept: null,
    ...patch,
  };
}
const paid = row(1, { openPrincipalCents: 0, paidCents: 25_000, kept: "PAID" });
const source = {
  rows: [paid, row(2), row(3), row(4)],
  orderId: ORDER,
  dueDay: 5,
  endsOn: "2026-04-30",
  fixedDiscountCents: 0,
};
const dues = (lines: ReturnType<typeof startSchedule>): string[] =>
  inOrder(lines).map((line) => line.dueDate);

void it("moves every later open installment and stretches the contract to the last one", () => {
  const { dueDay } = source;
  const lines = moveDue(startSchedule(source.rows), {
    key: key(2),
    dueDate: "2026-03-05",
    dueDay,
  });
  assert.deepEqual(dues(lines), ["2026-01-05", "2026-03-05", "2026-04-05", "2026-05-05"]);
  assert.equal(resultingEnd(lines, source), "2026-05-05");
  assert.equal(
    scheduleSummary(lines, source),
    "3 parcelas passam para o mês seguinte; o contrato vai até 05/05/2026.",
  );
  assert.deepEqual(scheduleInput(lines, source), {
    operations: [{ type: "SHIFT", installmentId: key(2), months: 1 }],
  });
});

void it("keeps the others and the term when only one moves", () => {
  const move = { key: key(2), dueDate: "2026-02-20", onlyThis: true };
  const lines = moveDue(startSchedule(source.rows), { ...move, dueDay: source.dueDay });
  assert.deepEqual(dues(lines), ["2026-01-05", "2026-02-20", "2026-03-05", "2026-04-05"]);
  assert.equal(
    scheduleSummary(lines, source),
    "1 parcela passa de 05/02/2026 para 20/02/2026; o contrato continua até 30/04/2026.",
  );
  assert.deepEqual(scheduleInput(lines, source), {
    operations: [{ type: "MOVE", installmentId: key(2), dueDate: "2026-02-20" }],
  });
});

void it("leaves later installments with a payment or a negotiation in place and says which", () => {
  const partly = row(3, { paidCents: 5000, openPrincipalCents: 20_000, kept: "PAID" });
  const draft = { ...source, rows: [paid, row(2), partly, row(4)] };
  const lines = postponeOpen(startSchedule(draft.rows), draft);
  assert.deepEqual(
    lines.map((line) => line.dueDate),
    ["2026-01-05", "2026-03-05", "2026-03-05", "2026-05-05"],
  );
  assert.deepEqual(scheduleInput(lines, draft).operations, [
    { type: "SHIFT", installmentId: key(2), months: 1 },
  ]);
  assert.deepEqual(scheduleShift(lines, draft)?.kept, [partly]);
});

void it("asks for each move, and the new end, when an amount changes along with the dates", () => {
  const lines = postponeOpen(startSchedule(source.rows), source).map((line) =>
    line.key === key(4) ? { ...line, cents: 20_000 } : line,
  );
  assert.deepEqual(scheduleInput(lines, source), {
    operations: [
      { type: "MOVE", installmentId: key(2), dueDate: "2026-03-05" },
      { type: "MOVE", installmentId: key(3), dueDate: "2026-04-05" },
      { type: "MOVE", installmentId: key(4), dueDate: "2026-05-05", amountCents: 20_000 },
    ],
    extendEndsOn: "2026-05-05",
  });
});

void it("takes day 31 through a short month and back", () => {
  const rows = [
    row(1, { dueDate: "2026-01-31" }),
    row(2, { dueDate: "2026-02-28" }),
    row(3, { dueDate: "2026-03-31" }),
  ];
  assert.deepEqual(dues(postponeOpen(startSchedule(rows), { dueDay: 31 })), [
    "2026-02-28",
    "2026-03-31",
    "2026-04-30",
  ]);
});

void it("sends a new day of the month to the whole sequence", () => {
  const { dueDay } = source;
  const lines = moveDue(startSchedule(source.rows), {
    key: key(2),
    dueDate: "2026-02-10",
    dueDay,
  });
  assert.deepEqual(dues(lines), ["2026-01-05", "2026-02-10", "2026-03-10", "2026-04-10"]);
  assert.deepEqual(scheduleInput(lines, source).operations, [
    { type: "SHIFT", installmentId: key(2), dueDay: 10 },
  ]);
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
  assert.deepEqual(scheduleTotal(lines, source), {
    paidCents: 25_000,
    openBeforeCents: 75_000,
    openAfterCents: 73_000,
  });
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

const onTime = { openPrincipalCents: 0, amountCents: 22_500, paidCents: 22_500 };

void it("suggests the agreed amount after an installment paid with the punctuality discount", () => {
  const rows = [row(1, { ...onTime, kept: "PAID" })];
  assert.equal(addLine(startSchedule(rows), "2026-02-01").at(-1)?.cents, 25_000);
  const partly = [row(1, { openPrincipalCents: 5000, paidCents: 20_000, kept: "PAID" })];
  assert.equal(addLine(startSchedule(partly), "2026-02-01").at(-1)?.cents, 25_000);
});

void it("keeps what was received apart from what is still owed", () => {
  const draft = { ...source, rows: [row(1, { ...onTime, kept: "PAID" }), row(2), row(3)] };
  assert.deepEqual(scheduleTotal(addLine(startSchedule(draft.rows), "2026-04-01"), draft), {
    paidCents: 22_500,
    openBeforeCents: 50_000,
    openAfterCents: 75_000,
  });
});

void it("takes the edits to the schedule someone else saved and says what no longer fits", () => {
  const start = startSchedule(source.rows);
  const edited = addLine(start, "2026-05-01")
    .filter((line) => line.key !== key(4))
    .map((line) => (line.key === key(2) ? { ...line, cents: 20_000 } : line))
    .map((line) => (line.key === key(3) ? { ...line, dueDate: "2026-03-20" } : line));
  const paidNow = row(2, { openPrincipalCents: 0, paidCents: 25_000, kept: "PAID" });
  const to = { ...source, rows: [paid, paidNow, row(3), row(4), row(5)] };
  assert.equal(sameSchedule(source, to), false);
  assert.equal(sameSchedule(to, { ...to, rows: to.rows.map((item) => ({ ...item })) }), true);
  const { lines, lost } = rebaseSchedule(edited, { from: source, to });
  assert.deepEqual(lost, [2]);
  assert.deepEqual(
    lines.map((line) => [line.before?.sequenceNumber ?? "new", line.dueDate, line.cents]),
    [
      [1, "2026-01-05", 25_000],
      [2, "2026-02-05", 25_000],
      [3, "2026-03-20", 25_000],
      [5, "2026-05-05", 25_000],
      ["new", "2026-05-05", 25_000],
    ],
  );
});

void it("lays out the open installments again and leaves the paid one alone", () => {
  const plan = { firstDue: "2026-03-31", count: 4, cents: 20_000 };
  const lines = remakeOpen(startSchedule(source.rows), plan);
  assert.deepEqual(dues(lines), [
    "2026-01-05",
    "2026-03-31",
    "2026-04-30",
    "2026-05-31",
    "2026-06-30",
  ]);
  assert.deepEqual(
    scheduleInput(lines, source).operations.map((operation) => operation.type),
    ["MOVE", "MOVE", "MOVE", "ADD"],
  );
  const fewer = remakeOpen(startSchedule(source.rows), { ...plan, count: 1 });
  assert.deepEqual(
    scheduleInput(fewer, source).operations.map((operation) => operation.type),
    ["MOVE", "REMOVE", "REMOVE"],
  );
});
