import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TreatmentForm } from "../../src/features/financial-treatments/treatment-dialog.js";
import { treatmentRequest } from "../../src/features/financial-treatments/treatment-request.js";
import {
  previewMatches,
  type TreatmentState,
} from "../../src/features/financial-treatments/use-treatment.js";
(globalThis as typeof globalThis & { React: typeof React }).React = React;
const row = {
  id: "97aa1d65-3bb3-4da5-9451-2ec0694d186a",
  party: { key: "student", name: "Aluna de teste" },
  sequenceNumber: 1,
  scheduleTotal: 12,
  origin: "TUITION" as const,
  description: null,
  dueDate: "2026-01-31",
  balanceCents: 101_000,
  chargesCents: 1000,
  agreedLateFeeCents: 0,
  suspendedUntil: null,
};
const state: TreatmentState = {
  available: {
    isPending: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: async () => {},
    refetch: () => Promise.resolve([]),
  },
  rows: [row],
  chosen: [row],
  visible: [row],
  selected: [row.id],
  showAll: true,
  mode: "reduce",
  amounts: { [row.id]: 500 },
  suspension: true,
  suspensionOnly: false,
  until: "",
  validUntil: null,
  reason: "",
  errors: {},
  error: undefined,
  pending: false,
  uncertain: false,
  isLocked: () => false,
  body: { current: null },
  balance: 101_000,
  charges: 1000,
  lateFee: 0,
  reduction: 500,
  acts: true,
  submit: async () => {},
  toggle: () => {},
  toggleAll: () => {},
  toggleShowAll: () => {},
  changeMode: () => {},
  changeAmount: () => {},
  changeSuspension: () => {},
  changeUntil: () => {},
  changeReason: () => {},
};
const render = (next: Partial<TreatmentState> = {}): string =>
  renderToStaticMarkup(
    createElement(TreatmentForm, { state: { ...state, ...next }, onClose: () => {} }),
  );
const submitButton = (html: string): string => {
  const button = /<button[^>]*type="submit"[^>]*>/.exec(html)?.[0];
  assert.ok(button);
  return button;
};

void it("keeps the agreement one submit form with named, masked, non-autofilled controls", () => {
  const html = render();
  assert.equal((html.match(/<form\b/g) ?? []).length, 1);
  assert.match(html, /id="financial-treatment"/);
  assert.match(html, /noValidate=""/i);
  assert.doesNotMatch(html, /type="date"|role="combobox"|<select/);
  const controls = (html.match(/<(?:input|textarea)\b[^>]*>/g) ?? []).filter(
    (tag) => !/type="(?:hidden|checkbox|radio)"/.test(tag) && !/aria-hidden="true"/.test(tag),
  );
  assert.deepEqual(
    controls.map((tag) => /\sname="([^"]+)"/.exec(tag)?.[1]),
    [`reduction-${row.id}`, "until", "reason"],
  );
  for (const control of controls) {
    assert.match(control, /placeholder="[^"]+"/);
    assert.match(control, /autoComplete="off"/i);
  }
  assert.match(html, /placeholder="dd\/mm\/aaaa"/);
});

void it("shows the result beside the choices and confirms without a review step", () => {
  const html = render({ reason: "Prazo combinado" });
  assert.match(html, /A parcela fica em[\s\S]*1\.005,00/);
  assert.match(html, /Confirmar acordo/);
  assert.doesNotMatch(html, /Revisar/);
  assert.doesNotMatch(submitButton(html), /\sdisabled=/);
});

void it("says why an agreement that changes nothing cannot be confirmed", () => {
  const html = render({ mode: "keep", suspension: false, reduction: 0, acts: false });
  assert.match(html, /Reduza encargos ou dê um novo vencimento\./);
  assert.match(submitButton(html), /\sdisabled=""/);
});

void it("locks edits and cancellation while leaving reconciliation available without rows", () => {
  const html = render({
    uncertain: true,
    isLocked: () => true,
    rows: [],
    chosen: [],
    visible: [],
    available: { ...state.available, isError: true },
  });
  assert.match(html, /<fieldset[^>]*disabled=""/);
  assert.match(html, /<button[^>]*disabled=""[^>]*><span[^>]*>Cancelar<\/span>/);
  assert.doesNotMatch(submitButton(html), /\sdisabled=/);
  assert.match(html, /Verificar confirmação/);
});

const draft = { ...state, studentId: undefined, suspension: false, reason: "Prazo combinado" };
void it("turns each choice into the reduction sent to the server", () => {
  const reductionFor = (next: Partial<typeof draft>): number | undefined =>
    treatmentRequest({ ...draft, ...next }).request?.rows[0]?.reductionCents;
  assert.equal(reductionFor({ mode: "reduce" }), 500);
  assert.equal(reductionFor({ mode: "forgive" }), 1000);
  assert.equal(reductionFor({ mode: "keep" }), 0, "a typed amount does not survive keeping");
  assert.ok(treatmentRequest({ ...draft, mode: "keep" }).errors.action);
  assert.ok(treatmentRequest({ ...draft, amounts: { [row.id]: 1001 } }).errors[row.id]);
});

void it("accepts the server preview only when it has the numbers on screen", () => {
  const line = {
    installmentId: row.id,
    party: row.party,
    sequenceNumber: 1,
    origin: row.origin,
    previousDueDate: row.dueDate,
    newDueDate: null,
    chargesCents: 1000,
    lateFeeCents: 0,
    reductionCents: 500,
    balanceCents: 101_000,
    resultingBalanceCents: 100_500,
    newInterestCents: 0,
    version: "line",
  };
  const matches = (next: Partial<typeof line>): boolean =>
    previewMatches({ date: "2026-02-10", version: "v", lines: [{ ...line, ...next }] }, draft);
  assert.equal(matches({}), true);
  assert.equal(matches({ balanceCents: 90_000 }), false);
  assert.equal(matches({ chargesCents: 1200 }), false);
  assert.equal(matches({ reductionCents: 400 }), false);
  assert.equal(previewMatches({ date: "2026-02-10", version: "v", lines: [] }, draft), false);
});
