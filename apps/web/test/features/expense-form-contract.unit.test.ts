import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement, createRef } from "react";
import { renderWithQueries } from "../support/query-render.js";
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
