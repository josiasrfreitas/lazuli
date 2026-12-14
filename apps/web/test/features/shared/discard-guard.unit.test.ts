import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  changedWordCharacters,
  isMeaningfulEdit,
} from "../../../src/features/shared/discard-guard.js";

void describe("discard guard rule", () => {
  void it("ignores a stray letter or a single digit typed in a text field", () => {
    assert.equal(isMeaningfulEdit("", { after: "a" }), false);
    assert.equal(isMeaningfulEdit("Ana", { after: "Anab" }), false);
    assert.equal(isMeaningfulEdit("14/05/2000", { after: "15/05/2000" }), false);
  });

  void it("asks once a word is typed or erased", () => {
    assert.equal(isMeaningfulEdit("", { after: "Ana" }), true);
    assert.equal(isMeaningfulEdit("Quer aula", { after: "Quer aula à noite" }), true);
    assert.equal(isMeaningfulEdit("Eduardo Pires Calado", { after: "Eduardo Calado" }), true);
  });

  void it("does not count spaces or punctuation as words", () => {
    assert.equal(changedWordCharacters("", "  ,. - "), 0);
    assert.equal(isMeaningfulEdit("", { after: "(8" }), false);
  });

  void it("counts any change in a decimal field such as a grade", () => {
    assert.equal(isMeaningfulEdit("", { after: "8", kind: "decimal" }), true);
    assert.equal(isMeaningfulEdit("7,5", { after: "7,5 ", kind: "decimal" }), false);
  });
});
