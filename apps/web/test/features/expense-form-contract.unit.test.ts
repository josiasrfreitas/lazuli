import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement, createRef } from "react";
import { renderWithQueries } from "../support/query-render.js";
import { RecurringExpenseTerms } from "../../src/features/expenses/recurring-expense-terms.js";
import { ExpenseForm } from "../../src/features/expenses/new-expense-dialog.js";

void it("offers a single form with a supplier list and named Brazilian money and date fields", () => {
  const html = renderWithQueries(
    createElement(ExpenseForm, {
      firstField: createRef<HTMLInputElement>(),
      suppliers: [{ name: "Fornecedor existente" }],
      createReason: () => Promise.reject(new Error("Unexpected creation")),
      onSave: () => {},
      close: () => {},
      pending: false,
      failure: null,
    }),
  );
  assert.match(html, /Fornecedor existente/);
  assert.match(html, /Recorrência mensal/);
  assert.match(html, /Compra já paga em dinheiro/);
  assert.doesNotMatch(html, /Resumo do pagamento/);
  assert.equal(html.match(/<form\b/g)?.length, 1);
  assert.match(html, /list="expense-suppliers"/);
  assert.match(html, /type="submit"/);
  assert.doesNotMatch(html, /type="date"/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /Busque um motivo ou escolha Outro/);
  assert.doesNotMatch(html, /Descreva o motivo/);
  const controls = (html.match(/<input\b[^>]*>/g) ?? []).filter((tag) =>
    tag.includes('data-slot="input"'),
  );
  assert.deepEqual(
    controls.map((tag) => /name="([^"]+)"/.exec(tag)?.[1]),
    ["supplier", "reasonSearch", "amount", "competence", "installmentCount", "dueDate"],
  );
  for (const tag of controls) {
    assert.match(tag, /placeholder="[^"]+"/);
    assert.match(tag, /autocomplete="off"/i);
  }
});

void it("offers a monthly amount, independent billing date and both ways to end the term", () => {
  const html = renderWithQueries(
    createElement(RecurringExpenseTerms, {
      amount: 12345,
      setAmount: () => {},
      error: null,
    }),
  );
  assert.match(html, /Valor mensal/);
  assert.match(html, /Até uma data/);
  assert.match(html, /Até cancelar/);
  const fields = html.match(/<input\b[^>]*>/g) ?? [];
  assert.deepEqual(
    fields.map((tag) => /name="([^"]+)"/.exec(tag)?.[1]),
    ["amount", "startsOn", "dueDate", "endsOn"],
  );
  for (const field of fields.slice(1)) {
    assert.match(field, /placeholder="DD\/MM\/AAAA"/);
    assert.match(field, /autoComplete="off"/i);
    assert.doesNotMatch(field, /type="date"/);
  }
});

void it("offers an explicit discard and keeps the original confirmation available after a lost response", () => {
  const html = renderWithQueries(
    createElement(ExpenseForm, {
      firstField: createRef<HTMLInputElement>(),
      suppliers: [],
      createReason: () => Promise.reject(new Error("Unexpected creation")),
      onSave: () => {},
      close: () => {},
      pending: false,
      failure: null,
      recovery: {
        submission: {
          supplierName: "Fornecedor",
          reasonText: "Papel",
          amountCents: 1000,
          dueDate: "2026-12-15",
          competence: "2026-12",
        },
        retryFocus: createRef<HTMLButtonElement>(),
        discard: () => {},
      },
    }),
  );
  assert.match(html, /<fieldset[^>]*\bdisabled/);
  assert.match(html, /type="button"[^>]*><span[^>]*>Descartar envio<\/span><\/button>/);
  assert.match(html, /type="submit"[^>]*><span[^>]*>Verificar confirmação<\/span><\/button>/);
  assert.match(html, /O envio pode já estar em Despesas/);
});
