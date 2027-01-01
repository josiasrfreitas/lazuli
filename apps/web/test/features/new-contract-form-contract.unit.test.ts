import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement } from "react";
import { mount, settle, press } from "../support/trpc-dom.js";

const { default: copyPt } = await import("../../src/i18n/pt.js");
const { NewContractDialog } = await import("../../src/features/contracts/contracts-page.js");

void it("opens one contract form with named controls, native calendars and shared currency input", async (context) => {
  const close = await mount(
    createElement(NewContractDialog, { open: true, onOpenChange: () => {}, onCreated: () => {} }),
    (path) => ({
      data:
        path === "finance.readContractOffer"
          ? {
              tuitionCeilingCents: 25000,
              maximumDiscountPct: 20,
              punctualityDiscountPct: 0,
              interestRatePctMonthly: 1,
              cancellationFeePct: 20,
            }
          : null,
    }),
  );
  context.after(close);
  assert.equal(document.forms.length, 1);
  const form = document.forms[0]!;
  assert.doesNotMatch(
    form.textContent ?? "",
    /Beneficiário e pagador|Condições do contrato|Plano de pagamento/u,
  );
  for (const name of [
    "studentSearch",
    "payerSearch",
    "firstDueDate",
    "endsOn",
    "agreedOn",
    "billingFirstDueDate",
    "payerCpf",
    "payerPhone",
    "payerRg",
    "payerEmail",
  ]) {
    const input = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    assert.ok(input, name);
    assert.ok(input.placeholder, name);
    assert.equal(input.autocomplete, "off", name);

    if (["firstDueDate", "endsOn", "agreedOn", "billingFirstDueDate"].includes(name))
      assert.equal(input.type, "date");
  }
  await settle(() => press(copyPt.tuitionPayments));
  const monthly = form.querySelector<HTMLInputElement>('input[name="monthlyAmount"]');
  assert.ok(monthly);
  assert.ok(Object.hasOwn(monthly.dataset, "currencyInput"));
  assert.ok(monthly.placeholder);
  assert.equal(monthly.autocomplete, "off");
});
