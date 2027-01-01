import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement, createRef } from "react";
import { renderWithQueries } from "../support/query-render.js";
import { SupplierPaymentForm } from "../../src/features/expenses/supplier-payment-dialog.js";

void it("starts with the outstanding amount per installment and a single dated payment confirmation", () => {
  const row = {
    id: "first",
    expenseId: "purchase",
    supplierId: "vendor",
    supplier: "Oficina",
    reason: "Reparo",
    amountCents: 100000,
    openCents: 60000,
    hasPaymentHistory: true,
    recurring: false,
    dueDate: "2026-11-20",
    competence: "2026-10-01",
  };
  const html = renderWithQueries(
    createElement(SupplierPaymentForm, {
      rows: [row, { ...row, id: "second", openCents: 5000, amountCents: 5000 }],
      balance: "ready",
      retryBalance: () => {},
      first: createRef<HTMLInputElement>(),
      methods: [{ code: "PIX", name: "Pix" }],
      methodsFailed: false,
      retryMethods: () => {},
      pending: false,
      failure: "",
      submit: () => {},
      close: () => {},
    }),
  );
  assert.equal(html.match(/<form\b/g)?.length, 1);
  assert.match(html, /type="submit"/);
  assert.match(html, /650,00/);
  assert.match(html, /Anexar comprovante após registrar/);
  assert.match(
    html,
    /role="checkbox"[^>]*aria-checked="false"|aria-checked="false"[^>]*role="checkbox"/,
  );
  const inputs = (html.match(/<input\b[^>]*>/g) ?? []).filter(
    (tag) => tag.includes('type="text"') || tag.includes('name="paidOn"'),
  );
  assert.deepEqual(
    inputs.map((tag) => /name="([^"]+)"/.exec(tag)?.[1]),
    ["valor-first", "valor-second", "paidOn"],
  );
  for (const input of inputs) {
    assert.match(input, /autoComplete="off"/i);
    assert.match(input, /placeholder="[^"]+"/);
  }
  assert.match(inputs[0]!, /600,00/);
  assert.match(inputs[1]!, /50,00/);
  assert.doesNotMatch(html, /type="date"/);
});
