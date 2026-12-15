import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { ReactElement } from "react";
import { mount, press, settle, waitFor, type Answer, type Wire } from "../support/trpc-dom.js";
import { PAYMENT_DRAFT, PAYMENT_PREVIEW, PAYMENT_ROW } from "../support/payment-draft.js";

const { useSuggestedDraft } =
  await import("../../src/features/installments/payment/suggested-draft.js");
const { draftReceipts, paymentDraftError } =
  await import("../../src/features/installments/payment/draft.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const TODAY = "2026-09-29";
const METHODS = [
  { id: "credit", code: "CREDIT", name: "Crédito", allowsExternalInstallments: true },
];
const SLIP = {
  id: "proof",
  file: undefined,
  error: "",
  fields: { date: "28/09/2026", cents: 10_000 },
};
const DRAFT = {
  ...PAYMENT_DRAFT,
  items: [{ ...PAYMENT_DRAFT.items[0]!, row: { ...PAYMENT_ROW, origin: "MATERIAL" as const } }],
};
type Preview = { date: string };

/** A book of R$ 230,00 planned in credit, 6 times, with the fee the server has on that request. */
const quoted = (pct: number): Wire =>
  PAYMENT_PREVIEW.map((row) => ({
    ...row,
    cardFee: { agreed: { pct, times: 6 }, configured: {} },
    line: {
      ...row.line,
      materialReceipt: {
        name: "Essentials 1",
        chargedCents: 25_556,
        feeCents: 2556,
        netCents: 23_000,
        plannedMethod: "CREDIT",
        plannedExternalInstallments: 6,
      },
    },
  }));

function Form(): ReactElement {
  const state = useSuggestedDraft(DRAFT, { methods: METHODS, proofs: { "receipt-one": SLIP } });
  const problem = paymentDraftError(state.draft, state.preview);
  return (
    <>
      <output>
        {JSON.stringify({
          ready: state.ready && problem === null,
          failed: state.failed,
          method: state.draft.method,
          receipts: draftReceipts(state.draft, state.preview),
        })}
      </output>
      <button type="button" onClick={state.retry}>
        Tentar de novo
      </button>
    </>
  );
}
type Shown = {
  ready: boolean;
  failed: boolean;
  method: string;
  receipts: { amountCents: number; cardFee?: { feeCents: number } }[];
};
const shown = (): Shown =>
  JSON.parse(document.querySelector("output")?.textContent ?? "{}") as Shown;

void it("registers nothing while the plan of the charge could not be read", async () => {
  let down = true;
  const answer: Answer = (_path, input) =>
    down && (input as Preview).date === TODAY ? { refused: "fora do ar" } : { data: quoted(10) };
  unmount = await mount(<Form />, answer);
  await waitFor("both answers", () => shown().failed || shown().ready);
  // The second request, on the date of the slip, did work.
  assert.equal(shown().ready, false);
  assert.notEqual(shown().receipts[0]?.amountCents, 23_000);
  down = false;
  await settle(() => press("Tentar de novo"));
  await waitFor("the plan", () => shown().ready);
  assert.equal(shown().method, "CREDIT");
  assert.equal(shown().receipts[0]?.amountCents, 9_000);
  assert.equal(shown().receipts[0]?.cardFee?.feeCents, 1_000);
});

void it("takes the amount and the fee from the same terms when the server changes them", async () => {
  unmount = await mount(<Form />, (_path, input) => ({
    data: quoted((input as Preview).date === TODAY ? 10 : 20),
  }));
  await waitFor("both answers", () => shown().ready);
  const [receipt] = shown().receipts;
  assert.equal(receipt?.amountCents, 9_000);
  assert.equal(receipt.cardFee?.feeCents, 1_000);
});
