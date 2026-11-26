import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ExpenseForm } from "../../src/features/expenses/new-expense-dialog.js";

void it("offers a single form with a supplier list and named Brazilian money and date fields", () => {
  const html = renderToStaticMarkup(
    createElement(ExpenseForm, {
      firstField: createRef<HTMLInputElement>(),
      suppliers: [{ name: "Fornecedor existente" }],
      onSave: () => {},
      close: () => {},
      pending: false,
      failed: false,
    }),
  );
  assert.match(html, /Fornecedor existente/);
  assert.equal(html.match(/<form\b/g)?.length, 1);
  assert.match(html, /list="expense-suppliers"/);
  assert.match(html, /type="submit"/);
  assert.doesNotMatch(html, /type="date"/);
  const controls = html.match(/<input\b[^>]*>/g) ?? [];
  assert.deepEqual(
    controls.map((tag) => /name="([^"]+)"/.exec(tag)?.[1]),
    ["supplier", "reason", "amount", "competence", "dueDate"],
  );
  for (const tag of controls) {
    assert.match(tag, /placeholder="[^"]+"/);
    assert.match(tag, /autocomplete="off"/i);
  }
});
