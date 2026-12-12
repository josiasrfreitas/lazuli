import assert from "node:assert/strict";
import { test } from "node:test";

import { translate } from "../../src/i18n/english.js";

void test("English copy uses school terminology in navigation, forms and page titles", () => {
  assert.equal(translate("Alunos | Lazuli"), "Students | Lazuli");
  assert.equal(translate("Buscar aluno"), "Search students");
  assert.equal(translate("Frequência"), "Attendance");
  assert.equal(translate("Notas"), "Grades");
  assert.equal(translate("Entrar"), "Sign in");
});

void test("calendar and pagination preserve the school day and counts", () => {
  assert.equal(translate("sábado, 12 de dezembro de 2026"), "Saturday, 12 December 2026");
  assert.equal(translate("Página 1 de 3"), "Page 1 of 3");
  assert.equal(translate("2 turmas"), "2 classes");
});

void test("unrecognized content, whitespace and Brazilian input formats remain intact", () => {
  for (const value of ["Maria Costa", "TC1-SEG/QUA-14:00", "12/12/2026", "R$ 23,40", "  "]) {
    assert.equal(translate(value), value);
  }
  assert.equal(translate(" Cancelar "), " Cancel ");
});
