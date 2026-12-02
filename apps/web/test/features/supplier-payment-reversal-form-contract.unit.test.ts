import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement, createRef } from "react";
import { renderWithQueries } from "../support/query-render.js";
import { SupplierPaymentReversalForm } from "../../src/features/expenses/supplier-payment-reversal.js";

void it("previews the whole Pix from the smaller installment and requires a reason before confirmation", () => {
  const html = renderWithQueries(
    createElement(SupplierPaymentReversalForm, {
      payment: {
        id: "pix",
        author: "Caixa",
        method: "Pix",
        paidOn: "2026-12-02",
        totalCents: 65000,
        reversal: null,
        proof: null,
        allocations: [
          { installmentId: "first", reason: "Conserto", dueDate: "2026-12-10", amountCents: 60000 },
          { installmentId: "second", reason: "Frete", dueDate: "2026-12-11", amountCents: 5000 },
        ],
      },
      installmentId: "second",
      first: createRef<HTMLInputElement>(),
      pending: false,
      error: "",
      submit: () => {},
      close: () => {},
    }),
  );
  assert.equal(html.match(/<form\b/g)?.length, 1);
  assert.match(html, /Conserto.*600,00.*Frete.*esta parcela.*50,00/s);
  const field = html.match(/<input\b[^>]+>/)?.[0] ?? "";
  for (const required of [
    /name="reason"/,
    /required/i,
    /autocomplete="off"/i,
    /placeholder="[^"]+"/,
  ])
    assert.match(field, required);
  assert.match(html, /type="submit"/);
});
