import assert from "node:assert/strict";
import { it } from "node:test";
import { parseReceipt } from "../../src/features/installments/payment/receipt-fields.js";
import {
  suggestedDraft,
  withReceiptFields,
} from "../../src/features/installments/payment/with-receipt-fields.js";
import { draftReceipts } from "../../src/features/installments/payment/draft.js";
import { PAYMENT_DRAFT, PAYMENT_PREVIEW } from "../support/payment-draft.js";

void it("selects the paid amount and transaction date among boleto fields", () => {
  assert.deepEqual(
    parseReceipt(
      "Vencimento: 20/11/2026\nValor: 1.300,00\nData do pagamento\n18 de novembro de 2026 às 13:45\nValor pago\nR$ 1.234,56",
    ),
    { date: "18/11/2026", cents: 123456 },
  );
});
void it("omits conflicting amounts and impossible or scheduled dates", () => {
  assert.deepEqual(parseReceipt("Valor pago: 12,00\nValor pago: 15,00\nData: 31/04/2026"), {});
  assert.deepEqual(parseReceipt("Pagamento agendado\nValor: 12,00\nData: 28/04/2026"), {});
});
void it("preserves manual fields and does not allocate a shared receipt", () => {
  const proofs = {
    "receipt-one": {
      id: "proof",
      file: undefined,
      error: "",
      fields: { date: "18/11/2026", cents: 12345 },
    },
  };
  const item = PAYMENT_DRAFT.items[0]!;
  const single = withReceiptFields(PAYMENT_DRAFT, { proofs, preview: [] });
  assert.equal(single.items[0]?.amount, 12345);
  assert.equal(single.date, "18/11/2026");
  const edited = withReceiptFields(
    { ...PAYMENT_DRAFT, dateEdited: true, items: [item, { ...item, amount: 500 }] },
    { proofs, preview: [] },
  );
  assert.equal(edited.date, PAYMENT_DRAFT.date);
  assert.deepEqual(
    edited.items.map((row) => row.amount),
    [undefined, 500],
  );
});
void it("takes the fee out of a slip for a book whose credit was only planned", () => {
  const [item] = PAYMENT_DRAFT.items;
  const [quoted] = PAYMENT_PREVIEW;
  assert.ok(item && quoted?.line);
  const draft = {
    ...PAYMENT_DRAFT,
    items: [{ ...item, row: { ...item.row, origin: "MATERIAL" as const } }],
  };
  const preview = [
    {
      ...quoted,
      cardFee: { agreed: { pct: 10, times: 6 }, configured: {} },
      line: {
        ...quoted.line,
        materialReceipt: {
          name: "Essentials 1",
          chargedCents: 22_222,
          feeCents: 2_222,
          netCents: 20_000,
          plannedMethod: "CREDIT",
          plannedExternalInstallments: 6,
        },
      },
    },
  ];
  const methods = [{ code: "CREDIT", allowsExternalInstallments: true }];
  const slip = { id: "proof", file: undefined, error: "", fields: { cents: 10_000 } };
  const known = { methods, preview, proofs: { "receipt-one": slip } };
  const [receipt] = draftReceipts(suggestedDraft(draft, known), preview);
  assert.equal(receipt?.amountCents, 9_000);
  assert.deepEqual(receipt.cardFee, { pct: 10, bearer: "STUDENT", feeCents: 1_000 });
  const odd = { ...known, proofs: { "receipt-one": { ...slip, fields: { cents: 10_005 } } } };
  const [whole] = draftReceipts(suggestedDraft(draft, odd), preview);
  assert.equal(whole?.amountCents, 9_004);
  assert.equal(whole.cardFee?.feeCents, 1_001, "the fee takes the cent that rounding left out");
  const absorbed = { ...draft, cardFees: { "receipt-one": { bearer: "SCHOOL" as const } } };
  assert.equal(draftReceipts(suggestedDraft(absorbed, known), preview)[0]?.amountCents, 10_000);
  const cash = { ...draft, method: "CASH", methodEdited: true };
  assert.equal(draftReceipts(suggestedDraft(cash, known), preview)[0]?.amountCents, 10_000);
});

void it("suggests the agreed late fee after its day, until somebody changes it", () => {
  const preview = PAYMENT_PREVIEW.map((row) => ({
    ...row,
    suggestedLateFee: { cents: 500, after: "2026-09-30" },
  }));
  const known = { preview, methods: [], proofs: {} };
  const late = { ...PAYMENT_DRAFT, date: "01/10/2026" };
  const feeOf = (draft: typeof late): number | null | undefined =>
    suggestedDraft(draft, known).items[0]?.charges?.lateFeeCents;
  const typed = (charges: {
    lateFeeCents?: number | null;
    forgiveCharges?: boolean;
  }): typeof late => ({
    ...late,
    items: late.items.map((item) => ({ ...item, charges })),
  });
  assert.equal(feeOf(late), 500);
  assert.equal(feeOf({ ...late, date: "30/09/2026" }), undefined);
  assert.equal(feeOf(typed({ lateFeeCents: 0 })), 0);
  assert.equal(feeOf(typed({ lateFeeCents: null })), null);
  assert.equal(feeOf(typed({ forgiveCharges: true })), undefined);
});
