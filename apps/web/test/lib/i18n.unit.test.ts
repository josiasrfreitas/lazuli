import assert from "node:assert/strict";
import { test } from "node:test";

import { formatMessage } from "../../src/i18n/format-message";
import pt from "../../src/i18n/pt";
import en from "../../src/i18n/en";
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

void test("the catalogs share stable keys and unambiguous Portuguese labels", () => {
  assert.deepEqual(Object.keys(pt).toSorted(), Object.keys(en).toSorted());
  assert.equal(new Set(Object.values(pt)).size, Object.keys(pt).length);
  assert.equal(pt.students, "Alunos");
  assert.equal(en.students, "Students");
  assert.equal(translate(pt.signIn), en.signIn);
});

const slots = (message: string): string[] => message.match(/\{\d+\}/gu)?.toSorted() ?? [];

void test("catalog interpolation preserves values and placeholder parity", () => {
  for (const key of Object.keys(pt) as (keyof typeof pt)[]) {
    assert.deepEqual(slots(pt[key]), slots(en[key]), key);
  }
  assert.equal(formatMessage("{1} {0}", "A{1}", "$&"), "$& A{1}");
  assert.equal(translate(formatMessage(pt.formatLastDays, 14)), "Last 14 days");
});
