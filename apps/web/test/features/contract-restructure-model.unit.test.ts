import assert from "node:assert/strict";
import { it } from "node:test";

import {
  EMPTY_DRAFT,
  draftOperations,
  isMovable,
  newLine,
  tuitionRows,
  withSelection,
  type ScheduleRow,
} from "../../src/features/students/profile/contract-restructure-model.js";

const ORDER = "00000000-0000-4000-8000-0000000000a1";
const OTHER_ORDER = "00000000-0000-4000-8000-0000000000a2";

function row(sequenceNumber: number, patch: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    installmentId: `00000000-0000-4000-8000-00000000000${sequenceNumber}`,
    orderId: ORDER,
    origin: "TUITION",
    sequenceNumber,
    dueDate: `2026-0${sequenceNumber}-10`,
    expectedAmountCents: 25_000,
    paidAmountCents: 0,
    status: "UPCOMING",
    ...patch,
  };
}

const rows = [
  row(3),
  row(1, { status: "PAID", paidAmountCents: 25_000 }),
  row(2, { status: "OVERDUE" }),
  row(4, { origin: "MATERIAL" }),
];
const tuition = tuitionRows(rows);
const contract = { rows: tuition, endsOn: "2026-12-31" };

void it("lists only tuition in due-date order and never lets paid principal move", () => {
  assert.deepEqual(
    tuition.map((item) => item.sequenceNumber),
    [1, 2, 3],
  );
  assert.deepEqual(
    tuition.map((item) => isMovable(item)),
    [false, true, true],
  );
  assert.equal(isMovable(row(5, { status: "OVERDUE", paidAmountCents: 100 })), false);
});

void it("proposes the chosen installments' own dates, splitting the open total", () => {
  const draft = withSelection(EMPTY_DRAFT, {
    selected: [row(2).installmentId, row(3).installmentId],
    rows: tuition,
  });
  assert.deepEqual(
    draft.lines.map((line) => [line.dueDate, line.amount]),
    [
      ["2026-02-10", ""],
      ["2026-03-10", ""],
    ],
  );
  const { input, errors } = draftOperations(
    { ...draft, lines: [...draft.lines, newLine("2026-04-10", "100,50")] },
    contract,
  );
  assert.deepEqual(errors, {});
  assert.deepEqual(input, {
    operations: [
      {
        type: "REDISTRIBUTE",
        installmentIds: [row(2).installmentId, row(3).installmentId],
        schedule: [
          { dueDate: "2026-02-10" },
          { dueDate: "2026-03-10" },
          { dueDate: "2026-04-10", amountCents: 10_050 },
        ],
      },
    ],
  });
});

void it("removes chosen installments, adds extra ones to the tuition order and extends the end", () => {
  const draft = {
    ...EMPTY_DRAFT,
    selected: [row(2).installmentId],
    action: "remove" as const,
    added: [newLine("2027-01-10", "250")],
    endsOn: "2027-01-31",
  };
  assert.deepEqual(draftOperations(draft, contract), {
    input: {
      operations: [
        { type: "REMOVE", installmentId: row(2).installmentId },
        { type: "ADD", orderId: ORDER, dueDate: "2027-01-10", amountCents: 25_000 },
      ],
      extendEndsOn: "2027-01-31",
    },
    errors: {},
  });
});

void it("asks for what is missing before any preview", () => {
  assert.ok(draftOperations(EMPTY_DRAFT, contract).errors.selection);
  const added = newLine("", "");
  const { errors } = draftOperations({ ...EMPTY_DRAFT, added: [added] }, contract);
  assert.ok(errors[`added.${added.key}`]);
  const mixed = [row(2), row(3, { orderId: OTHER_ORDER })];
  const split = draftOperations(
    withSelection(EMPTY_DRAFT, {
      selected: mixed.map((item) => item.installmentId),
      rows: mixed,
    }),
    { rows: mixed, endsOn: null },
  );
  assert.ok(split.errors.selection);
});
