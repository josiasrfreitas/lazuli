import assert from "node:assert/strict";
import { it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  contractInputFromFields,
  contractPreview,
  emptyContractFields,
  suggestMonthlyAmount,
} from "../../src/features/contracts/contract-form-model.js";
import {
  fieldErrors,
  monthlyAmountError,
} from "../../src/features/contracts/new-contract-state.js";
import { PaymentSection } from "../../src/features/contracts/contract-payment-section.js";
import { paymentPlanLabel } from "../../src/features/contracts/contract-form-model.js";
import {
  onTimePlanLabel,
  setupTuitionPreview,
} from "../../src/features/contracts/contract-setup-model.js";

(globalThis as typeof globalThis & { React: typeof React }).React = React;
function renderPayment(element: React.ReactElement): string {
  const queryClient = new QueryClient();
  try {
    return renderToStaticMarkup(
      React.createElement(trpc.Provider, {
        client: createTRPCClient(),
        queryClient,
        children: React.createElement(QueryClientProvider, { client: queryClient }, element),
      }),
    );
  } finally {
    queryClient.clear();
  }
}
const commandId = "00000000-0000-4000-8000-000000000001";
const fields = {
  ...emptyContractFields,
  studentId: "00000000-0000-4000-8000-000000000002",
  payerId: "00000000-0000-4000-8000-000000000003",
  agreedOn: "31/01/2026",
  firstDueDate: "31/01/2026",
  endsOn: "31/05/2026",
  monthlyAmount: "250,00",
  materialStageIds: "00000000-0000-4000-8000-000000000004",
  materialCategory: "ADULT",
  materialTotal: "73440",
  materialQuoteVersion: "a".repeat(64),
  paymentPlan: "special",
  installmentCount: "3",
};
const offer = {
  tuitionCeilingCents: 25_000,
  maximumDiscountPct: 20,
  punctualityDiscountPct: 20,
  interestRatePctMonthly: 2,
  cancellationFeePct: 10,
};

for (const [input, cents] of [
  ["", 20_000],
  ["0", 25_000],
  ["12,5", 21_875],
] as const) {
  void it(`previews the monthly price with punctuality input ${JSON.stringify(input)}`, () => {
    const draft = { ...fields, punctualityDiscountPct: input };
    assert.equal(contractPreview(draft, offer)?.onTimeMonthlyCents, cents);
  });
}

void it("rejects an invalid discount in the setup preview and on submission", () => {
  const draft = { ...fields, punctualityDiscountPct: "101" };
  assert.equal(setupTuitionPreview({ fields: draft, offer }), null);
  assert.equal(contractInputFromFields(draft, commandId).success, false);
});

void it("shows the on-time amount of each installment in the selected plan", () => {
  const draft = {
    ...fields,
    endsOn: "31/01/2027",
    installmentCount: "6",
    punctualityDiscountPct: "12",
  };
  const preview = setupTuitionPreview({ fields: draft, offer });
  assert.match(onTimePlanLabel({ fields: draft, offer, preview }) ?? "", /^6 × R\$\s440,00$/u);
});

void it("prefills the global tuition while preserving a manually edited monthly amount", () => {
  const initial = suggestMonthlyAmount(emptyContractFields, {
    tuitionCeilingCents: 25_000,
    edited: false,
  });
  assert.equal(initial.monthlyAmount, "250.00");
  assert.equal(
    suggestMonthlyAmount(initial, { tuitionCeilingCents: 30_000, edited: false }).monthlyAmount,
    "300.00",
  );
  assert.equal(
    suggestMonthlyAmount(
      { ...initial, monthlyAmount: "230.00" },
      { tuitionCeilingCents: 30_000, edited: true },
    ).monthlyAmount,
    "230.00",
  );
  assert.equal(
    suggestMonthlyAmount(
      { ...initial, monthlyAmount: "" },
      { tuitionCeilingCents: 30_000, edited: true },
    ).monthlyAmount,
    "",
  );
});

void it("allows a monthly amount above the reference or below the discount floor, and refuses an impossible one", () => {
  assert.equal(monthlyAmountError("260,00"), undefined);
  assert.equal(monthlyAmountError("25,00"), undefined);
  for (const impossible of ["", "0", "-25,00", "abc"])
    assert.notEqual(monthlyAmountError(impossible), undefined);
  assert.equal(
    contractPreview({ ...fields, monthlyAmount: "260,00" }, offer)?.chargedMonthlyCents,
    26_000,
  );
});

void it("shows the persisted monetary limit error at the monthly amount field", () => {
  const overflow = { ...fields, monthlyAmount: "5368709.12" };
  assert.deepEqual(fieldErrors(contractInputFromFields(overflow, commandId), false), {
    monthlyAmount: "O total do contrato ultrapassa o limite permitido.",
  });
});

void it("submits the active plan and ignores the inactive special draft", () => {
  assert.equal(contractInputFromFields(fields, commandId).data?.installmentCount, 3);
  const common = { ...fields, paymentPlan: "common", installmentCount: "invalid" };
  const parsed = contractInputFromFields(common, commandId);
  assert.equal(parsed.success, true);
  assert.equal(Object.hasOwn(parsed.data, "installmentCount"), false);
  assert.equal(contractPreview(common, offer)?.installments.length, 4);
  const special = contractPreview(fields, offer);
  assert.deepEqual(
    special?.installments.map((row) => row.amountCents),
    [33333, 33333, 33334],
  );
  assert.equal(special?.endsOn, "2026-05-31");
});

for (const installmentCount of ["", "0", "1.5", "121", "invalid"]) {
  void it(`directs quantity error to its field for ${JSON.stringify(installmentCount)}`, () => {
    const invalid = { ...fields, installmentCount };
    const parsed = contractInputFromFields(invalid, commandId);
    assert.deepEqual(fieldErrors(parsed, false), {
      installmentCount: "Informe uma quantidade inteira entre 1 e a duração do contrato em meses.",
    });
    assert.equal(contractPreview(invalid, offer), null);
  });
}

void it("shows nominal calendar entries and a truthful variable summary", () => {
  const markup = renderPayment(
    React.createElement(PaymentSection, {
      fields,
      errors: {},
      offer,
      preview: contractPreview(fields, offer),
      change: () => {},
    }),
  );
  assert.match(markup, /2 × R\$\s333,33 \+ 1 × R\$\s333,34/u);
  assert.match(markup, /aria-label="Calendário de parcelas"/);
  assert.doesNotMatch(markup, /Ver calendário completo/);
  assert.match(markup, /31\/01\/2026/);
  assert.match(markup, /28\/02\/2026/);
  assert.match(markup, /31\/03\/2026/);
  assert.match(markup, /333,34/);
  assert.match(markup, /Parcelamento avançado/);
  assert.match(markup, /name="installmentCount"/);
  assert.equal(paymentPlanLabel(3, null), "3 parcelas · valores variáveis");
  assert.match(paymentPlanLabel(3, 100_000), /^3 × R\$\s1\.000,00$/);
});

void it("keeps the tuition-only calendar inside the advanced plan", () => {
  const common = { ...fields, paymentPlan: "common" };
  const markup = renderPayment(
    React.createElement(PaymentSection, {
      fields: common,
      errors: {},
      offer,
      preview: contractPreview(common, offer),
      change: () => {},
    }),
  );
  assert.match(markup, /aria-expanded="false"/);
  assert.doesNotMatch(markup, /aria-label="Calendário de parcelas"/);
});
