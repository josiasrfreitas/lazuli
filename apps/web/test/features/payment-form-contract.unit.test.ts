import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import { PaymentForm } from "../../src/features/installments/payment/payment-dialog.js";
import { receiptToJoin } from "../../src/features/installments/payment/payment-lines.js";
import type { PaymentFormState } from "../../src/features/installments/payment/logic.js";
import { PAYMENT_DRAFT, PAYMENT_PREVIEW } from "../support/payment-draft.js";
(globalThis as typeof globalThis & { React: typeof React }).React = React;
const state: PaymentFormState = {
  methods: [],
  methodsLoading: false,
  methodsError: false,
  draft: PAYMENT_DRAFT,
  preview: PAYMENT_PREVIEW,
  dispatch: () => {},
  loading: false,
  error: null,
  submitting: false,
  uncertain: false,
  signedOut: false,
  touched: false,
  registered: false,
  uploading: false,
  proofs: {},
  setProof: () => {},
  setProofError: () => {},
  attachItemProof: () => {},
  finish: () => {},
  revision: 0,
  submit: () => {},
  refresh: () => {},
  isSubmitting: () => false,
};
function renderForm(formState: PaymentFormState): string {
  const queryClient = new QueryClient();
  const html = renderToStaticMarkup(
    createElement(trpc.Provider, {
      client: createTRPCClient(),
      queryClient,
      children: createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(PaymentForm, { state: formState, onClose: () => {} }),
      ),
    }),
  );
  queryClient.clear();
  return html;
}
const PIX = { id: "pix", code: "PIX", name: "Pix", allowsExternalInstallments: false };
const CREDIT = { id: "credit", code: "CREDIT", name: "Crédito", allowsExternalInstallments: true };

void it("renders one real form with masked date and compact named payment controls", () => {
  const html = renderForm(state);
  assert.equal((html.match(/<form\b/g) ?? []).length, 1);
  assert.match(html, /id="register-payments"/);
  assert.match(html, /noValidate=""/i);
  assert.doesNotMatch(html, /type="date"/);
  const inputs = (html.match(/<input\b[^>]*>/g) ?? []).filter(
    (tag) => !tag.includes('type="hidden"') && !tag.includes('aria-hidden="true"'),
  );
  // Amount, search (closed), date and third party (closed).
  assert.equal(inputs.length, 4);
  for (const input of inputs) {
    assert.match(input, /name="[^"]+"/);
    assert.match(input, /placeholder="[^"]+"/);
    assert.match(input, /autoComplete="off"/i);
    assert.match(input, /data-size="sm"/);
  }
  assert.match(html, /name="third-party-receipt-one"/);
  assert.match(html, /por pontualidade/u);
  assert.doesNotMatch(html, /de juros/);
  assert.match(html, /Registrar R\$\u00A0230,00/);
  assert.doesNotMatch(html, /Continuar|Stepper|Pagamento registrado/);
});

void it("offers the third-party name only for Pix", () => {
  assert.match(renderForm(state), /Pix de terceiro/);
  const cash = renderForm({ ...state, draft: { ...PAYMENT_DRAFT, method: "CASH" } });
  assert.doesNotMatch(cash, /Pix de terceiro/);
});

void it("offers every method, custom ones included, and marks the chosen one", () => {
  const custom = {
    id: "custom",
    code: "CUSTOM_1",
    name: "Vale",
    allowsExternalInstallments: false,
  };
  const html = renderForm({ ...state, methods: [PIX, CREDIT, custom] });
  assert.match(html, /aria-pressed="true"[^>]*>Pix</);
  assert.match(html, /aria-pressed="false"[^>]*>Vale</);
  assert.match(html, /aria-label="Outra forma de pagamento"/);
});

void it("asks for the card installments of the receipt and never for a card fee", () => {
  const draft = {
    ...PAYMENT_DRAFT,
    method: "CREDIT",
    externalFinancing: true,
    externalInstallments: { "receipt-one": "18" },
  };
  const html = renderForm({ ...state, methods: [PIX, CREDIT], draft });
  assert.match(
    html,
    /name="times-receipt-one"[^>]*value="18"|value="18"[^>]*name="times-receipt-one"/,
  );
  // 17 × 12,77 + 12,91 = 230,00: the parts on screen always add up to the total.
  assert.match(html, /18× de R\$\u00A012,77, a última de R\$\u00A012,91/);
  assert.match(html, /A escola recebe uma única vez/);
  assert.doesNotMatch(html, /Taxa do cartão/);
});

void it("shows preview failure without claiming settlement or successful registration", () => {
  const preview = [
    {
      installmentId: PAYMENT_DRAFT.items[0]!.row.installmentId,
      line: null,
      error: "Parcela alterada",
    },
  ];
  const html = renderForm({ ...state, preview, error: "Falha na prévia" });
  assert.match(html, /Prévia indisponível/);
  assert.match(html, /Parcela alterada/);
  assert.match(html, /Falha na prévia/);
  assert.match(html, /Atualizar prévia e conferir/);
  assert.doesNotMatch(html, /Pagamento registrado/);
});

void it("shows a recovery action when payment methods cannot load", () => {
  const html = renderForm({ ...state, methodsError: true });
  assert.match(html, /Não foi possível carregar as formas de pagamento/);
  assert.match(html, /Tentar novamente/);
});

void it("opens the main entry with an accessible search field inside the payment form", () => {
  const html = renderForm({ ...state, draft: { ...state.draft, items: [] }, preview: [] });
  assert.match(
    html,
    /aria-label="Nome do responsável ou aluno"[^>]*name="search"|name="search"[^>]*aria-label="Nome do responsável ou aluno"/,
  );
  assert.match(html, /aria-expanded="true"[^>]*>[\s\S]*?Fechar busca/);
  assert.match(html, /type="submit"[^>]*disabled=""|disabled=""[^>]*type="submit"/);
  assert.equal((html.match(/<form\b/g) ?? []).length, 1);
});

void it("locks the data and keeps a way out while the result is unknown or a proof is missing", () => {
  const uncertain = renderForm({ ...state, uncertain: true });
  assert.match(uncertain, /<fieldset disabled=""/);
  assert.match(uncertain, /Verificar registro/);
  assert.match(uncertain, /sem duplicar o pagamento/);
  assert.doesNotMatch(uncertain, /Atualizar prévia e conferir/);
  const registered = renderForm({ ...state, registered: true, error: "Falha no envio" });
  assert.match(registered, /<fieldset disabled=""/);
  assert.match(registered, /Reenviar comprovante/);
  assert.match(registered, /Concluir sem reenviar/);
});

void it("says what was read from the proof and what was refused", () => {
  const file = new File(["x"], "comprovante.pdf", { type: "application/pdf" });
  const proof = { id: "proof", file, error: "" };
  assert.match(
    renderForm({ ...state, proofs: { "receipt-one": proof } }),
    /comprovante\.pdf[\s\S]*Lendo comprovante…/,
  );
  const read = { ...proof, fields: { date: "28/09/2026", cents: 23_000 } };
  assert.match(
    renderForm({ ...state, proofs: { "receipt-one": read } }),
    /28\/09\/2026 · R\$\u00A0230,00/,
  );
  const refused = { id: "proof", file: undefined, error: "Arquivo grande demais" };
  assert.match(
    renderForm({ ...state, proofs: { "receipt-one": refused } }),
    /role="alert"[^>]*>Arquivo grande demais/,
  );
});

void it("names each receipt by payer and keeps its allocated installments together", () => {
  const first = PAYMENT_DRAFT.items[0]!;
  const draft = {
    ...PAYMENT_DRAFT,
    items: [
      { ...first, amount: 10000 },
      {
        ...first,
        row: { ...first.row, installmentId: "second-installment", sequenceNumber: 2 },
        amount: 5000,
      },
      {
        ...first,
        receiptId: "separate-receipt",
        row: {
          ...first.row,
          installmentId: "third-installment",
          payer: { id: "other-payer", name: "Outro pagador" },
        },
        amount: 7000,
      },
    ],
  };
  const html = renderForm({ ...state, draft });
  const sections = html.match(/<section\b[\s\S]*?<\/section>/g) ?? [];
  assert.equal(sections.length, 2);
  assert.match(sections[0], /Pagador homônimo/);
  assert.match(sections[0], /R\$\u00A0150,00/);
  assert.match(sections[0], /name="received-second-installment"/);
  assert.match(sections[0], /Foi pago separado/);
  assert.doesNotMatch(sections[0], /Outro pagador|received-third-installment/);
  assert.match(sections[1]!, /Outro pagador/);
  assert.match(sections[1]!, /R\$\u00A070,00/);
  assert.match(sections[1]!, /name="received-third-installment"/);
  assert.doesNotMatch(sections[1]!, /Foi pago separado|Juntar/);
  assert.match(html, /3 cobranças/);
  assert.match(html, /Registrar R\$\u00A0220,00/);
});

void it("puts a separated charge back only beside the same payer and without a proof", () => {
  const first = PAYMENT_DRAFT.items[0]!;
  const separated = {
    ...first,
    receiptId: "receipt-two",
    row: { ...first.row, installmentId: "second-installment" },
  };
  const draft = { ...PAYMENT_DRAFT, items: [first, separated] };
  assert.equal(receiptToJoin(separated, { draft, proofs: {} }), "receipt-one");
  const proof = { id: "proof", file: new File([], "pix.png"), error: "" };
  assert.equal(receiptToJoin(separated, { draft, proofs: { "receipt-one": proof } }), null);
  assert.equal(receiptToJoin(separated, { draft, proofs: { "receipt-two": proof } }), null);
  const other = {
    ...separated,
    row: { ...separated.row, payer: { id: "other-payer", name: "Outro" } },
  };
  assert.equal(
    receiptToJoin(other, { draft: { ...draft, items: [first, other] }, proofs: {} }),
    null,
  );
});

void it("does not accept an invalid received amount as a settlement", () => {
  for (const amount of [0, null, 30000]) {
    const draft = { ...PAYMENT_DRAFT, items: [{ ...PAYMENT_DRAFT.items[0]!, amount }] };
    const html = renderForm({ ...state, draft });
    assert.match(html, /aria-invalid="true"/);
    assert.match(html, /Até R\$\u00A0230,00/);
  }
});
