import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  changedWordCharacters,
  isFilledField,
  isMeaningfulWork,
} from "../../../src/features/shared/discard-guard.js";

void describe("discard guard rule", () => {
  void it("does not take a few letters or a short number for a filled field", () => {
    assert.equal(isFilledField({ before: "", after: "An" }), false);
    assert.equal(isFilledField({ before: "Ana", after: "Anab" }), false);
    assert.equal(isFilledField({ before: "", after: "120" }), false);
    assert.equal(isFilledField({ before: "", after: "14/05/2000" }), false);
    assert.equal(isFilledField({ before: "", after: "14:30" }), false);
  });

  void it("takes a name, document, phone or erased text for a filled field", () => {
    assert.equal(isFilledField({ before: "", after: "Ana" }), true);
    assert.equal(isFilledField({ before: "", after: "123.456.789-09" }), true);
    assert.equal(isFilledField({ before: "", after: "(82) 99999-0000" }), true);
    assert.equal(isFilledField({ before: "Eduardo Pires", after: "" }), true);
  });

  void it("does not count spaces or punctuation as words", () => {
    assert.equal(changedWordCharacters("", "  ,. - "), 0);
    assert.equal(isFilledField({ before: "", after: "(8" }), false);
  });

  void it("asks from two filled fields", () => {
    const name = { before: "", after: "Maria Eduarda dos Santos Pires Calado" };
    assert.equal(isMeaningfulWork([]), false);
    assert.equal(isMeaningfulWork([name]), false);
    assert.equal(isMeaningfulWork([name, { before: "", after: "ab" }]), false);
    assert.equal(isMeaningfulWork([name, { before: "", after: "ana@example.com" }]), true);
  });

  void it("asks for five words typed in one free text", () => {
    const note = (after: string, before = ""): Parameters<typeof isMeaningfulWork>[0] => [
      { before, after, multiline: true },
    ];
    assert.equal(isMeaningfulWork(note("Prefere aulas à noite")), false);
    assert.equal(isMeaningfulWork(note("Prefere aulas à noite sempre")), true);
    assert.equal(isMeaningfulWork(note("Quer aula à noite e revisão hoje", "Quer aula")), true);
    assert.equal(isMeaningfulWork(note("Quer aula à noite, hoje", "Quer aula à noite")), false);
  });
});
