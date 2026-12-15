import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { JSDOM } from "jsdom";

// The guard listens on the document it finds at import time.
const { window } = new JSDOM("<body></body>");
Object.assign(globalThis, {
  window,
  document: window.document,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
});
after(() => window.close());
const { forgetDiscardScope, hasMeaningfulInput } =
  await import("../../../src/features/shared/discard-guard.js");

const SCOPE = "new-student";
type TextControl = HTMLInputElement | HTMLTextAreaElement;

function mount(html: string): HTMLElement {
  window.document.body.innerHTML = `<div data-slot="dialog-content" data-discard-scope="${SCOPE}">${html}</div>`;
  return surface();
}

function surface(): HTMLElement {
  const found = window.document.querySelector<HTMLElement>("[data-slot=dialog-content]");
  assert.ok(found);
  return found;
}

function control(name: string): TextControl {
  const found = window.document.querySelector<TextControl>(`[name="${name}"]`);
  assert.ok(found);
  return found;
}

function focus(name: string): TextControl {
  const field = control(name);
  field.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
  return field;
}

/** A person focusing a field and leaving it with `value`. */
function type(name: string, value: string): void {
  const field = focus(name);
  field.value = value;
  field.dispatchEvent(new window.InputEvent("input", { bubbles: true }));
}

beforeEach(() => forgetDiscardScope(SCOPE));

void describe("work typed in a dialog", () => {
  void it("ignores a focused amount the form reformats or fills by itself", () => {
    const dialog = mount('<input name="amount" inputmode="decimal" value="250" />');
    focus("amount").value = "250,00";
    assert.equal(hasMeaningfulInput(dialog), false);
  });

  void it("ignores amounts, dates and times, however many were typed", () => {
    const dialog = mount(
      '<input name="fee" inputmode="decimal" /><input name="price" data-currency-input="" />' +
        '<input name="birthDate" inputmode="numeric" /><input name="startTime" />',
    );
    type("fee", "12,5");
    type("price", "R$ 1.250,00");
    type("birthDate", "14/05/2000");
    type("startTime", "14:30");
    assert.equal(hasMeaningfulInput(dialog), false);
  });

  void it("closes on a single word or a single full name", () => {
    const dialog = mount('<input name="fullName" role="combobox" /><input name="phone" />');
    type("fullName", "Ana");
    assert.equal(hasMeaningfulInput(dialog), false);
    type("fullName", "Maria Eduarda dos Santos Pires");
    assert.equal(hasMeaningfulInput(dialog), false);
  });

  void it("asks once two text fields are really filled", () => {
    const dialog = mount('<input name="fullName" role="combobox" /><input name="phone" />');
    type("fullName", "Maria Eduarda");
    type("phone", "(82) 9");
    assert.equal(hasMeaningfulInput(dialog), false);
    type("phone", "(82) 99999-0000");
    assert.equal(hasMeaningfulInput(dialog), true);
  });

  void it("asks for a free text with several words, not for one word", () => {
    const dialog = mount('<textarea name="notes"></textarea>');
    type("notes", "Urgente");
    assert.equal(hasMeaningfulInput(dialog), false);
    type("notes", "Prefere aulas à noite porque trabalha");
    assert.equal(hasMeaningfulInput(dialog), true);
  });

  void it("takes a single-line note for free text, but not a name, a street or a search", () => {
    const dialog = mount(
      '<input name="trial-notes" /><input name="lead-name" /><input name="street" /><input name="teacher" role="combobox" />',
    );
    type("lead-name", "Maria Eduarda dos Santos Pires Calado");
    assert.equal(hasMeaningfulInput(dialog), false);
    type("lead-name", "");
    type("street", "Rua das Flores da Ponta Verde");
    assert.equal(hasMeaningfulInput(dialog), false);
    type("street", "");
    type("teacher", "Rafael da Costa Lima Menezes");
    assert.equal(hasMeaningfulInput(dialog), false);
    type("teacher", "");
    type("trial-notes", "Levar material da unidade dois");
    assert.equal(hasMeaningfulInput(dialog), true);
  });

  void it("ignores fields the system fills, even when the person visits them", () => {
    const dialog = mount(
      '<input name="city" /><input name="neighborhood" /><input name="email" />',
    );
    for (const [name, value] of [
      ["city", "Maceió"],
      ["neighborhood", "Ponta Verde"],
      ["email", "ana@example.com"],
    ] as const) {
      focus(name).value = value;
      focus(name);
    }
    assert.equal(hasMeaningfulInput(dialog), false);
  });

  void it("does not credit the person with a system value they only touched up", () => {
    const dialog = mount('<input name="city" /><input name="email" />');
    for (const [name, value] of [
      ["city", "Maceió"],
      ["email", "ana@example.com"],
    ] as const) {
      focus(name).value = value;
      type(name, `${value}x`);
    }
    assert.equal(hasMeaningfulInput(dialog), false);
  });

  void it("stops counting text the person erased", () => {
    const dialog = mount('<input name="email" /><input name="phone" />');
    type("email", "ana@example.com");
    type("phone", "(82) 99999-0000");
    type("phone", "");
    assert.equal(hasMeaningfulInput(dialog), false);
  });

  void it("treats a search that ended in a choice as a dropdown", () => {
    const dialog = mount(
      '<input name="teacher" role="combobox" /><input name="stage" role="combobox" />' +
        '<div role="listbox"><div role="option">Beatriz</div></div>',
    );
    const option = window.document.querySelector("[role=option]");
    assert.ok(option);
    for (const name of ["teacher", "stage"]) {
      type(name, "Beat");
      option.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
      control(name).value = "Beatriz Albuquerque";
    }
    assert.equal(hasMeaningfulInput(dialog), false);
  });
});

void describe("forms with steps", () => {
  const studentStep = '<input name="fullName" role="combobox" /><input name="phone" />';

  void it("keeps counting what was typed in a step that left the screen", () => {
    mount(studentStep);
    type("fullName", "Maria Eduarda");
    type("phone", "(82) 99999-0000");
    const address = mount('<input name="address.street" />');
    assert.equal(hasMeaningfulInput(address), true);
    assert.equal(hasMeaningfulInput(SCOPE), true);
  });

  void it("adds fields across steps and holds earlier steps to the same limit", () => {
    mount(studentStep);
    type("fullName", "Maria Eduarda");
    mount('<input name="address.street" />');
    assert.equal(hasMeaningfulInput(SCOPE), false);
    type("address.street", "Rua das Flores");
    assert.equal(hasMeaningfulInput(SCOPE), true);
  });

  void it("counts a field once when the person returns to its step", () => {
    mount(studentStep);
    type("fullName", "Maria");
    mount('<input name="address.street" />');
    mount(studentStep);
    control("fullName").value = "Maria";
    type("fullName", "Maria Eduarda Pires");
    assert.equal(hasMeaningfulInput(SCOPE), false);
  });

  void it("starts clean after the form is closed", () => {
    mount(studentStep);
    type("fullName", "Maria Eduarda");
    type("phone", "(82) 99999-0000");
    forgetDiscardScope(SCOPE);
    assert.equal(hasMeaningfulInput(SCOPE), false);
  });
});
