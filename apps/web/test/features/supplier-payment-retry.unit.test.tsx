import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { createRef } from "react";
import type { SupplierPaymentInput } from "@lazuli/validators";
import { mount, press, settle, type, waitFor } from "../support/trpc-dom.js";

const { SupplierPaymentDialog } =
  await import("../../src/features/expenses/supplier-payment-dialog.js");

const ROW = {
  id: "15300000-0000-4000-8000-000000000101",
  expenseId: "purchase",
  supplierId: "vendor",
  supplier: "Oficina",
  reason: "Reparo",
  amountCents: 100_000,
  openCents: 100_000,
  hasPaymentHistory: false,
  recurring: false,
  dueDate: "2026-11-20",
  competence: "2026-10-01",
};
let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});
const dialog = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="dialog-content"]:not([data-ending-style])');

void it("evidence: reopening after a lost answer", async () => {
  const sent: SupplierPaymentInput[] = [];
  unmount = await mount(
    <SupplierPaymentDialog
      rows={[ROW]}
      onPaid={() => {}}
      onConflict={() => {}}
      successFocus={createRef()}
    />,
    (path, input) => {
      if (path === "finance.paymentMethods") return { data: [{ code: "PIX", name: "Pix" }] };
      if (path !== "finance.recordSupplierPayment") return { data: null };
      sent.push(input as SupplierPaymentInput);
      if (sent.length === 1) throw new Error("answer lost");
      return { data: { id: sent.at(-1)!.paymentId } };
    },
  );
  for (let round = 0; round < 2; round++) {
    await settle(() => press("Registrar pagamento"));
    await waitFor("the methods", () => /Pix/.test(dialog()?.textContent ?? ""));
    await settle(() => type(`[name="valor-${ROW.id}"]`, "400,00"));
    await settle(() => press("Pix"));
    await settle(() => press("Confirmar pagamento"));
    await waitFor("the request", () => sent.length === round + 1);
    if (round === 0) await settle(() => press("Cancelar"));
  }
  assert.deepEqual(sent[1], sent[0]);
});
