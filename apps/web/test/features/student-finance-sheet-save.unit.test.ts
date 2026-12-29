import assert from "node:assert/strict";
import { sheetTotals } from "../../src/features/students/finance/sheet-totals.js";
import { fullMonthly } from "../../src/features/students/finance/scholarship.js";
import { test } from "node:test";

import type { Charge, LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { ledgerSheetSchema, type StudentLedger } from "@lazuli/validators";
import { blockedBy, savingOf } from "../../src/features/students/finance/sheet-save.js";
import {
  addedExtra,
  asFree,
  discountOver,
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
import { initialSheet } from "../../src/features/students/finance/sheet-initial.js";
import {
  forgetSheet,
  keepSheet,
  lastSheetDraft,
  openedSheet,
  sheetDraft,
} from "../../src/features/students/finance/sheet-draft.js";
import { payerExtras, payerLacks } from "../../src/features/students/finance/payer.js";
import { changeLines, lineWords } from "../../src/features/students/finance/texts.js";
import type { SheetTarget } from "../../src/features/students/finance/store.js";
import { ENROLLMENT, TODAY, chargeId, studentLedger, tuition } from "../support/student-ledger.js";

const NEW: SheetTarget = { mode: "new", enrollmentId: null };
const RENEW: SheetTarget = { mode: "renew", enrollmentId: ENROLLMENT };
const STAY = chargeId(60);
const ROOM = chargeId(61);
const TERMS = { lateFee: 500, interest: 250, punctuality: 2500, discount: null };
const opened = (ledger: StudentLedger, target: SheetTarget): SheetState =>
  initialSheet(ledger, { target, today: TODAY });
const written = (first: string, count: number): SheetState =>
  withTerms(withAmount(replan(opened(studentLedger(), NEW), { first, count }), 25_000), TERMS);
type Mine = ReturnType<typeof savingOf> & { row: LedgerEnrollment; charges: Charge[] };
const mine = (
  state: SheetState,
  { target = NEW, ledger = studentLedger() }: { target?: SheetTarget; ledger?: StudentLedger } = {},
): Mine => {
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
  state = patched(state, { id: first!.id, receipts: [onDueReceipt(first!, state)] });
  state = patched(state, {
    id: second!.id,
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
  state = patched(state, { id: first!.id, receipts: [onDueReceipt(first!, state)] });
  state = withTerms(state, { ...TERMS, punctuality: 5000 });
  assert.equal(tuitionIn(state.rows)[0]!.receipts[0]!.cents, 20_000);
  assert.equal(onDueReceipt(last!, state).on, TODAY);
});

void test("without a tuition the contract waits, and the rest is saved without it", () => {
  const state = addedExtra(opened(studentLedger(), NEW), "ENROLLMENT_FEE");
  assert.equal(blockedBy(state), "monthly");
  const without = withAgreement(state, false);
  assert.equal(blockedBy(without), null);
  const { row, charges } = mine(without);
  assert.deepEqual([row.agreed, row.contractId, row.monthly, row.rules], [false, null, null, []]);
  assert.deepEqual(
    charges.map(({ kind }) => kind),
    ["ENROLLMENT_FEE"],
  );
});

void test("a full scholarship is chosen, and no installments alone is only something missing", () => {
  const none = replan(written("2027-01-10", 3), { first: "2027-01-10", count: 0 });
  assert.equal(blockedBy(none), "no-installments");
  let state = asFree(written("2027-01-10", 3));
  assert.equal(blockedBy({ ...state, monthly: null }), "free-monthly");
  state = { ...state, scholarship: { pct: 100, agreement: " Filha de professora " } };
  assert.equal(sheetTotals(state).total, 0);
  const charged = replan(state, { first: "2027-01-10", count: 2 });
  assert.equal(charged.scholarship, null);
  assert.equal(mine(charged).extras.sheet?.scholarship, undefined);
  assert.equal(mine(charged).row.monthly, 25_000);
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
  const state = opened(studying(), RENEW);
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
    const { next, row, extras } = mine(renewed(from), { target: RENEW, ledger: studying() });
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
  const planned = mine(renewed("2027-02-22", { target: { planId: ROOM } }), {
    target: RENEW,
    ledger: studying(),
  });
  assert.deepEqual(planned.row.classes, []);
  assert.deepEqual(planned.extras.sheet?.move?.target, { planId: ROOM });
  const same = mine(renewed(TODAY, { same: true }), { target: RENEW, ledger: studying() });
  assert.deepEqual(same.row.classes, []);
  assert.equal(same.extras.sheet?.move?.effectiveDate, TODAY);
  assert.equal(blockedBy({ ...renewed(TODAY, { same: true }), previous: "end" }), "class-planned");
});

void test("ending the current one today cancels what was to come and enters the class by itself", () => {
  const state: SheetState = { ...renewed(TODAY, { stageId: chargeId(64) }), previous: "end" };
  const { next, row, extras } = mine(state, { target: RENEW, ledger: studying() });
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
  assert.equal(mine(rearranged(state, { id: last, to: 0 })).extras.sheet?.order?.[0], last);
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
    tuition(1, { due: "2026-08-20" }),
    tuition(2, { due: "2026-09-20" }),
    tuition(3, { due: "2026-10-20", kind: "OTHER", description: "Camiseta" }),
  ];
  const change = {
    id: chargeId(90),
    at: "",
    text: "",
    undone: false,
    enrollments: [],
    charges: rows.map((row) => ({ id: row.id, before: row, after: { ...row, canceled: true } })),
  };
  const lines = changeLines(change as never, studentLedger()).map((line) => lineWords(line));
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "2 mensalidades canceladas, de 20/08/2026 a 20/09/2026");
  assert.match(lines[1]!, /Camiseta.*Cancelada$/);
});

void test("someone new who pays goes whole, and what is missing is said until then", () => {
  const fresh = { name: "", document: "", phone: "", email: "" };
  const lacks = (patch: object): string | null =>
    payerLacks({ id: "", name: "", fresh: { ...fresh, ...patch } });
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

type Before = { contract?: number; monthly?: number; tuition?: string[]; others?: "MATERIAL"[] };
function before({ contract, monthly, tuition: dues = [], others = [] }: Before): StudentLedger {
  const ledger = studentLedger([
    ...dues.map((due, index) => tuition(index + 1, { due })),
    ...others.map((kind) => tuition(9, { due: "2026-08-10", kind, description: "Livro 1" })),
  ]);
  const [row] = ledger.enrollments;
  Object.assign(row!, { start: "2026-08-10", end: "2027-01-10", monthly: monthly ?? null });
  if (contract === undefined) {
    Object.assign(row!, { agreed: false, contractId: null, rules: [] });
    ledger.details.contracts = {};
  } else
    ledger.details.contracts = {
      [ENROLLMENT]: {
        payer: { id: STAY, name: "Pessoa Inventada" },
        signedOn: null,
        signatureVersion: 1,
        scholarshipPct: contract,
        scholarshipAgreement: contract > 0 ? "Combinado" : null,
      },
    } as never;
  return ledger;
}
void test("only a scholarship on record is renewed as one; the rest is charged as written", () => {
  const months = ["2026-08-10", "2026-09-10", "2026-10-10"];
  const cases: [string, Before, number, number | null][] = [
    ["only the period", {}, 6, null],
    ["only a book", { others: ["MATERIAL"] }, 6, null],
    ["a contract without installments", { contract: 0, monthly: 25_000 }, 6, null],
    ["a contract", { contract: 0, monthly: 25_000, tuition: months }, 3, null],
    ["half a scholarship", { contract: 50, monthly: 12_500, tuition: months }, 3, 50],
    ["a full scholarship", { contract: 100 }, 0, 100],
  ];
  for (const [name, was, count, pct] of cases) {
    const ledger = before(was);
    const sheet = opened(ledger, RENEW);
    assert.equal(tuitionIn(sheet.rows).length, count, name);
    const state = withAmount(sheet, 30_000);
    const { row, extras, charges } = mine(state, { target: RENEW, ledger });
    assert.equal(extras.sheet?.scholarship?.pct ?? null, pct, name);
    assert.equal(row.monthly, pct === 100 ? null : 30_000, name);
    assert.equal(sheetTotals(state).total, 30_000 * count, name);
    assert.equal(charges.length, count, name);
  }
  const studied = studying();
  Object.assign(studied.enrollments[0]!, { agreed: false, contractId: null, rules: [] });
  assert.ok(tuitionIn(opened(studied, RENEW).rows).length > 0, "only a class");
});

void test("what is typed in the sheet stays in the tab and never in the browser's storage", () => {
  const stored = new Map<string, string>();
  let asks = false;
  Object.assign(globalThis, {
    addEventListener: () => (asks = true),
    removeEventListener: () => (asks = false),
    sessionStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  });
  const state = written("2027-01-10", 3);
  keepSheet(STAY, { target: { ...NEW, back: "/formacao" }, state });
  assert.equal(sheetDraft(STAY, NEW)?.state, state);
  assert.deepEqual(lastSheetDraft(STAY)?.target, NEW);
  assert.equal(sheetDraft(STAY, RENEW), null);
  assert.equal(stored.size, 0);
  // Only with the sheet on the screen.
  assert.equal(asks, false);
  const leave = openedSheet(STAY, NEW);
  assert.equal(asks, true);
  forgetSheet(STAY, NEW);
  assert.equal(asks, false);
  leave();
  assert.equal(lastSheetDraft(STAY), null);
});

void test("discounts never take the total below nothing, and are pointed out", () => {
  const state = withAmount(written("2027-01-10", 4), 30_000);
  const more = { ...state, terms: { ...state.terms, discount: 40_000, punctuality: 1450 } };
  assert.equal(sheetTotals(more).total, 0);
  assert.equal(sheetTotals(more).onTime, 0);
  assert.equal(blockedBy(more), "discount");
  assert.deepEqual(discountOver(more), {
    term: "discount",
    monthly: 30_000,
    byTotal: false,
  });
  const both = { ...state, terms: { ...state.terms, discount: 20_000, punctuality: 15_000 } };
  assert.equal(sheetTotals(both).total, 40_000);
  assert.equal(sheetTotals(both).onTime, 0);
  assert.equal(discountOver(both)?.term, "punctuality");
  const fits = { ...state, terms: { ...state.terms, discount: 20_000, punctuality: 10_000 } };
  assert.equal(blockedBy(fits), null);
});

const AGREE: SheetTarget = { mode: "new", enrollmentId: ENROLLMENT, combine: true };
void test("the first contract is written in the enrollment that was there, as it was", () => {
  const ledger = before({ others: ["MATERIAL"] });
  const [known] = ledger.enrollments;
  let state = withAmount(opened(ledger, AGREE), 30_000);
  assert.equal(tuitionIn(state.rows).length, 6);
  const { next, extras } = savingOf(ledger, { state, target: AGREE });
  const [row, ...more] = next.enrollments;
  assert.deepEqual(more, []);
  assert.equal(extras.sheet?.enrollmentId, ENROLLMENT);
  assert.equal(extras.sheet?.renews, undefined);
  assert.deepEqual({ ...row, contractId: null, agreed: false, monthly: null, rules: [] }, known);
  assert.equal(next.charges.length, ledger.charges.length + 6);
  // A class in the enrollment holds its period; no end yet leaves the count for the person.
  state = { ...state, start: "2026-09-10", first: "2026-09-10" };
  if (known!.classes.length > 0) assert.equal(blockedBy(state), "class-outside");
  Object.assign(known!, { end: known!.start });
  state = withAmount(opened(ledger, AGREE), 30_000);
  assert.equal(blockedBy(state), "no-installments");
  assert.equal(blockedBy(replan(state, { first: state.first, count: 4 })), null);
});
