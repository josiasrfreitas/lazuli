import assert from "node:assert/strict";
import { it } from "node:test";

import {
  EMPTY_DRAFT,
  draftOperations,
  draftTotal,
  isDateOnly,
  newLine,
  withSelection,
  type RestructureDraft,
  type ScheduleRow,
} from "../../src/features/students/profile/contract-restructure-model.js";

const ORDER = "00000000-0000-4000-8000-0000000000a1";

function row(sequenceNumber: number, patch: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    installmentId: `00000000-0000-4000-8000-00000000000${sequenceNumber}`,
    orderId: ORDER,
    sequenceNumber,
    dueDate: `2026-0${sequenceNumber}-10`,
    amountCents: 50_000,
    openPrincipalCents: 50_000,
    chargesCents: 0,
    paidCents: 0,
    waived: false,
    ...patch,
  };
}

const paid = row(1, { openPrincipalCents: 30_000, paidCents: 20_000 });
// R$ 510,00 with interest: the principal is still R$ 500,00.
const overdue = row(2, { chargesCents: 1_000 });
const smaller = row(3, { amountCents: 30_000, openPrincipalCents: 30_000 });
const rows = [paid, overdue, smaller];
const contract = { rows, orderId: ORDER, endsOn: "2026-12-31" };

function choose(...selected: ScheduleRow[]): RestructureDraft {
  return withSelection(EMPTY_DRAFT, {
    selected: selected.map((item) => item.installmentId),
    rows,
  });
}
function edit(draft: RestructureDraft, change: { index: number; patch: object }): RestructureDraft {
  return {
    ...draft,
    lines: draft.lines.map((line, index) =>
      index === change.index ? { ...line, ...change.patch } : line,
    ),
  };
}

void it("proposes each installment's own date and principal: R$ 500 and R$ 300, not twice R$ 400", () => {
  const draft = choose(overdue, smaller);
  assert.deepEqual(
    draft.lines.map((line) => [line.dueDate, line.amount]),
    [
      ["2026-02-10", "500,00"],
      ["2026-03-10", "300,00"],
    ],
  );
  const moved = edit(edit(draft, { index: 0, patch: { dueDate: "2026-02-25" } }), {
    index: 1,
    patch: { dueDate: "2026-03-25" },
  });
  assert.deepEqual(draftOperations(moved, contract), {
    input: {
      operations: [
        { type: "MOVE", installmentId: overdue.installmentId, dueDate: "2026-02-25" },
        { type: "MOVE", installmentId: smaller.installmentId, dueDate: "2026-03-25" },
      ],
    },
    errors: {},
  });
  assert.deepEqual(draftTotal(moved, contract), { beforeCents: 130_000, afterCents: 130_000 });
});

void it("lets one amount raise the total and shows the difference before the preview", () => {
  const draft = edit(choose(overdue, smaller), { index: 1, patch: { amount: "350,50" } });
  assert.deepEqual(draftOperations(draft, contract).input.operations, [
    {
      type: "MOVE",
      installmentId: smaller.installmentId,
      dueDate: "2026-03-10",
      amountCents: 35_050,
    },
  ]);
  assert.deepEqual(draftTotal(draft, contract), { beforeCents: 130_000, afterCents: 135_050 });
});

void it("gives a blank amount what is left of the chosen principal, without the charges", () => {
  const draft = edit(choose(overdue), { index: 0, patch: { amount: "" } });
  const split = { ...draft, lines: [...draft.lines, newLine("2026-04-10", "100,50")] };
  assert.deepEqual(draftOperations(split, contract), {
    input: {
      operations: [
        {
          type: "MOVE",
          installmentId: overdue.installmentId,
          dueDate: "2026-02-10",
          amountCents: 39_950,
        },
        { type: "ADD", orderId: ORDER, dueDate: "2026-04-10", amountCents: 10_050 },
      ],
    },
    errors: {},
  });
  const nothingLeft = { ...draft, lines: [...draft.lines, newLine("2026-04-10", "500")] };
  assert.ok(draftOperations(nothingLeft, contract).errors.selection);
  assert.equal(draftTotal(nothingLeft, contract), null);
});

void it("lets paid and waived installments change only their date", () => {
  assert.deepEqual(
    [paid, overdue, row(4, { waived: true, openPrincipalCents: 0 })].map((item) =>
      isDateOnly(item),
    ),
    [true, false, true],
  );
  const draft = edit(choose(paid), { index: 0, patch: { dueDate: "2026-06-10" } });
  assert.deepEqual(draftOperations(draft, contract).input.operations, [
    { type: "MOVE", installmentId: paid.installmentId, dueDate: "2026-06-10" },
  ]);
  const removal = draftOperations({ ...draft, action: "remove" }, contract);
  assert.ok(removal.errors.selection);
});

void it("keeps typed values when another installment is chosen and drops a removed line", () => {
  const typed = edit(choose(overdue), { index: 0, patch: { amount: "450,00" } });
  const both = withSelection(typed, {
    selected: [overdue.installmentId, smaller.installmentId],
    rows,
  });
  assert.deepEqual(
    both.lines.map((line) => line.amount),
    ["450,00", "300,00"],
  );
  const merged = { ...both, lines: both.lines.slice(0, 1) };
  assert.deepEqual(draftOperations(merged, contract).input.operations, [
    {
      type: "MOVE",
      installmentId: overdue.installmentId,
      dueDate: "2026-02-10",
      amountCents: 45_000,
    },
    { type: "REMOVE", installmentId: smaller.installmentId },
  ]);
  assert.deepEqual(draftTotal(merged, contract), { beforeCents: 130_000, afterCents: 95_000 });
});

void it("removes chosen installments, adds extra ones to the tuition order and extends the end", () => {
  const draft = {
    ...EMPTY_DRAFT,
    selected: [overdue.installmentId],
    action: "remove" as const,
    added: [newLine("2027-01-10", "250")],
    endsOn: "2027-01-31",
  };
  assert.deepEqual(draftOperations(draft, contract), {
    input: {
      operations: [
        { type: "REMOVE", installmentId: overdue.installmentId },
        { type: "ADD", orderId: ORDER, dueDate: "2027-01-10", amountCents: 25_000 },
      ],
      extendEndsOn: "2027-01-31",
    },
    errors: {},
  });
  assert.deepEqual(draftOperations({ ...EMPTY_DRAFT, endsOn: "2027-01-31" }, contract), {
    input: { operations: [], extendEndsOn: "2027-01-31" },
    errors: {},
  });
});

void it("asks for what is missing before any preview", () => {
  assert.ok(draftOperations(EMPTY_DRAFT, contract).errors.selection);
  assert.ok(draftOperations(choose(overdue), contract).errors.selection);
  const added = newLine("", "");
  const { errors } = draftOperations({ ...EMPTY_DRAFT, added: [added] }, contract);
  assert.ok(errors[`added.${added.key}`]);
});

void it("adds the first installment to a contract left without any", () => {
  const added = [{ ...newLine("2026-04-10", "450,00") }];
  const { input, errors } = draftOperations({ ...EMPTY_DRAFT, added }, { ...contract, rows: [] });
  assert.deepEqual(errors, {});
  assert.deepEqual(input.operations, [
    { type: "ADD", orderId: ORDER, dueDate: "2026-04-10", amountCents: 45_000 },
  ]);
});

void it("shifts from the earliest chosen installment, by months, day or both", () => {
  const draft = { ...choose(smaller, overdue), action: "shift" as const };
  const shifted = (shift: { months: string; dueDay: string }): object =>
    draftOperations({ ...draft, shift }, contract).input.operations;
  const base = { type: "SHIFT", installmentId: overdue.installmentId };
  assert.deepEqual(draftOperations(draft, contract).input.operations, [{ ...base, months: 1 }]);
  assert.deepEqual(shifted({ months: "2", dueDay: "25" }), [{ ...base, months: 2, dueDay: 25 }]);
  assert.deepEqual(shifted({ months: "", dueDay: "5" }), [{ ...base, dueDay: 5 }]);
  assert.deepEqual(draftTotal(draft, contract), { beforeCents: 130_000, afterCents: 130_000 });
  for (const shift of [
    { months: "0", dueDay: "" },
    { months: "1,5", dueDay: "" },
    { months: "1", dueDay: "32" },
  ])
    assert.deepEqual(Object.keys(draftOperations({ ...draft, shift }, contract).errors), ["shift"]);
});
