import assert from "node:assert/strict";
import { test } from "node:test";

import { ledgerSheetSchema, type StudentLedger } from "@lazuli/validators";
import {
  blockedBy,
  fullMonthly,
  savingOf,
} from "../../src/features/students/finance/sheet-save.js";
import {
  addedExtra,
  initialSheet,
  onDueReceipt,
  patched,
  rearranged,
  replan,
  tuitionIn,
  withAgreement,
  withAmount,
  withTerms,
  type SheetState,
} from "../../src/features/students/finance/sheet-state.js";
import { payerExtras, payerLacks } from "../../src/features/students/finance/payer.js";
import { changeLines, lineWords } from "../../src/features/students/finance/texts.js";
import type { SheetTarget } from "../../src/features/students/finance/store.js";
import { ENROLLMENT, TODAY, chargeId, studentLedger, tuition } from "../support/student-ledger.js";

const NEW: SheetTarget = { mode: "new", enrollmentId: null };
const RENEW: SheetTarget = { mode: "renew", enrollmentId: ENROLLMENT };
const STAY = chargeId(60);
const ROOM = chargeId(61);
const TERMS = { lateFee: 500, interest: 250, punctuality: 2500, discount: null };
const written = (first: string, count: number): SheetState =>
  withTerms(
    withAmount(
      replan(initialSheet(studentLedger(), NEW, TODAY), { first, count }, false),
      25_000,
      false,
    ),
    TERMS,
  );
const mine = (state: SheetState, target = NEW, ledger = studentLedger()) => {
  const { next, extras } = savingOf(ledger, { state, target });
  return {
    next,
    extras,
    row: next.enrollments.find(({ id }) => id === state.id)!,
    charges: next.charges.filter(({ enrollmentId }) => enrollmentId === state.id),
  };
};

void test("a paid installment says how it was settled: on time, with its discount", () => {
  let state = written("2026-11-10", 3);
  const [first, second] = tuitionIn(state.rows);
  state = patched(state, first!.id, { receipts: [onDueReceipt(first!, state)] });
  state = patched(state, second!.id, {
    receipts: [{ ...onDueReceipt(second!, state), cents: 10_000 }],
  });
  const { charges, row, extras } = mine(state);
  const [paid, partial, open] = tuitionIn(charges);
  assert.deepEqual(
    [paid!.receipts[0]!.cents, paid!.settled?.punctual, paid!.settled?.excess],
    [22_500, 2500, 0],
  );
  assert.equal(partial!.receipts[0]!.cents, 10_000);
  assert.ok(partial!.settled);
  assert.deepEqual([open!.receipts.length, open!.settled], [0, null]);
  assert.ok(row.contractId);
  assert.equal(row.rules.length, 1);
  assert.equal(extras.sheet?.agreedOn, "2026-11-10");
  ledgerSheetSchema.parse(extras.sheet);
});

void test("marks of who paid on time follow the terms; a coming one came in today", () => {
  let state = written("2026-11-10", 3);
  const [first, , last] = tuitionIn(state.rows);
  state = patched(state, first!.id, { receipts: [onDueReceipt(first!, state)] });
  state = withTerms(state, { ...TERMS, punctuality: 5000 });
  assert.equal(tuitionIn(state.rows)[0]!.receipts[0]!.cents, 20_000);
  assert.equal(onDueReceipt(last!, state).on, TODAY);
});

void test("without a tuition the contract waits, and the rest is saved without it", () => {
  const state = addedExtra(initialSheet(studentLedger(), NEW, TODAY), "ENROLLMENT_FEE");
  assert.equal(blockedBy(state), "monthly");
  const without = withAgreement(state, false, false);
  assert.equal(blockedBy(without), null);
  const { row, charges } = mine(without);
  assert.deepEqual([row.agreed, row.contractId, row.monthly, row.rules], [false, null, null, []]);
  assert.deepEqual(
    charges.map(({ kind }) => kind),
    ["ENROLLMENT_FEE"],
  );
});

void test("no installments is a full scholarship of the amount written", () => {
  let state = replan(written("2027-01-10", 3), { first: "2027-01-10", count: 0 }, false);
  assert.equal(blockedBy({ ...state, monthly: null }), "free-monthly");
  state = { ...state, scholarship: { pct: 100, agreement: " Filha de professora " } };
  const { row, extras } = mine(state);
  assert.equal(row.monthly, null);
  assert.deepEqual(extras.sheet?.scholarship, {
    pct: 100,
    monthly: 25_000,
    agreement: "Filha de professora",
  });
  assert.equal(fullMonthly(12_500, 50), 25_000);
  assert.equal(fullMonthly(null, 50), null);
});

function studying(): StudentLedger {
  const ledger = studentLedger();
  ledger.enrollments[0]!.classes = [
    { id: STAY, classId: STAY, name: "Turma de hoje", from: "2026-08-10", to: null },
  ];
  ledger.details.openStays = {
    [STAY]: { leavesFrom: "2026-08-10", scheduled: false, attended: true, entries: [] },
  };
  return ledger;
}
function renewed(from: string, room: object = {}): SheetState {
  const state = initialSheet(studying(), RENEW, TODAY);
  return {
    ...state,
    start: TODAY,
    classes: [{ id: chargeId(62), classId: ROOM, name: "Turma nova", from, to: null }],
    going: {
      progressId: chargeId(63),
      kind: "ADVANCE",
      leaves: STAY,
      room: {
        key: ROOM,
        target: { classId: ROOM },
        opensOn: "2026-08-10",
        closesOn: "2027-08-10",
        same: false,
        stageId: null,
        ...room,
      },
    },
  };
}

void test("a renewal enters the new class by the move, and leaves the old one when it is today", () => {
  for (const [from, to] of [
    [TODAY, TODAY],
    ["2027-02-22", null],
  ] as const) {
    const { next, row, extras } = mine(renewed(from), RENEW, studying());
    assert.deepEqual(
      row.classes.map(({ classId }) => classId),
      [ROOM],
    );
    assert.equal(next.enrollments.find(({ id }) => id === ENROLLMENT)!.classes[0]!.to, to);
    assert.deepEqual(extras.sheet?.move, {
      sourceProgressId: chargeId(63),
      kind: "ADVANCE",
      target: { classId: ROOM },
      effectiveDate: from,
    });
    assert.equal(extras.sheet?.renews, ENROLLMENT);
    assert.equal(extras.closing, undefined);
  }
});

void test("a planned class and another stage of the same class have nobody entering", () => {
  const planned = mine(renewed("2027-02-22", { target: { planId: ROOM } }), RENEW, studying());
  assert.deepEqual(planned.row.classes, []);
  assert.deepEqual(planned.extras.sheet?.move?.target, { planId: ROOM });
  const same = mine(renewed(TODAY, { same: true }), RENEW, studying());
  assert.deepEqual(same.row.classes, []);
  assert.equal(same.extras.sheet?.move?.effectiveDate, TODAY);
  assert.equal(blockedBy({ ...renewed(TODAY, { same: true }), previous: "end" }), "class-planned");
});

void test("ending the current one today cancels what was to come and enters the class by itself", () => {
  const state: SheetState = { ...renewed(TODAY, { stageId: chargeId(64) }), previous: "end" };
  const { next, row, extras } = mine(state, RENEW, studying());
  assert.equal(extras.sheet?.move, undefined);
  assert.deepEqual(extras.closing, {
    enrollmentId: ENROLLMENT,
    reason: "COMPLETED",
    on: TODAY,
    leaving: [{ stayId: STAY, on: TODAY }],
  });
  assert.deepEqual(extras.sheet?.stages, [{ stayId: chargeId(62), stageId: chargeId(64) }]);
  assert.equal(row.classes.length, 1);
  const old = next.charges.filter(({ enrollmentId }) => enrollmentId === ENROLLMENT);
  assert.deepEqual(
    old.map(({ canceled }) => canceled),
    [false, true, true],
  );
});

void test("the order of the books goes only when somebody dragged them", () => {
  let state = written("2027-01-10", 1);
  state = addedExtra(addedExtra(state, "ENROLLMENT_FEE"), "OTHER");
  assert.equal(mine(state).extras.sheet?.order, undefined);
  const last = state.rows.at(-1)!.id;
  assert.equal(mine(rearranged(state, last, 0)).extras.sheet?.order?.[0], last);
});

void test("two classes of the past follow each other; a second one still to come waits", () => {
  const classes = ["2026-08-10", "2026-10-10"].map((from, index) => ({
    id: chargeId(70 + index),
    classId: chargeId(72 + index),
    name: `Turma ${index}`,
    from,
    to: null,
  }));
  const state = { ...written("2026-08-10", 6), classes };
  assert.equal(blockedBy(state), null);
  assert.deepEqual(
    mine(state).row.classes.map(({ to }) => to),
    ["2026-10-10", null],
  );
  const later = [classes[0]!, { ...classes[1]!, from: "2027-01-05" }];
  assert.equal(blockedBy({ ...state, classes: later }), "class-later");
  assert.equal(blockedBy({ ...state, start: "2026-09-01" }), "class-outside");
});

void test("installments canceled together are told in one line, and one alone keeps its own", () => {
  const rows = [
    tuition(1, "2026-08-20"),
    tuition(2, "2026-09-20"),
    tuition(3, "2026-10-20", { kind: "OTHER", description: "Camiseta" }),
  ];
  const change = {
    id: chargeId(90),
    at: "",
    text: "",
    undone: false,
    enrollments: [],
    charges: rows.map((row) => ({ id: row.id, before: row, after: { ...row, canceled: true } })),
  };
  const lines = changeLines(change as never).map((line) => lineWords(line));
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "2 mensalidades canceladas, de 20/08/2026 a 20/09/2026");
  assert.match(lines[1]!, /Camiseta.*Cancelada$/);
});

void test("someone new who pays goes whole, and what is missing is said until then", () => {
  const fresh = { name: "", document: "", phone: "", email: "" };
  const lacks = (patch: object) => payerLacks({ id: "", name: "", fresh: { ...fresh, ...patch } });
  const person = { name: "Pessoa Inventada", document: "12.345.678-9" };
  assert.equal(payerLacks(null), "Escolha quem paga.");
  assert.equal(lacks({}), "Escreva o nome de quem paga.");
  assert.match(lacks({ name: person.name })!, /CPF ou RG/);
  assert.match(lacks(person)!, /telefone ou e-mail/);
  assert.equal(lacks({ ...person, phone: "82 90000-0000" }), null);
  const payer = { id: "", name: "", fresh: { ...fresh, ...person, phone: "82 90000-0000" } };
  assert.deepEqual(payerExtras({ ...payer, another: true }), {
    newPayer: {
      name: person.name,
      documentType: "RG",
      documentNumber: person.document,
      phone: "82 90000-0000",
      email: undefined,
    },
    payerIsAnother: true,
  });
  assert.deepEqual(payerExtras({ id: STAY, name: "Outra" }), { payerId: STAY });
});
