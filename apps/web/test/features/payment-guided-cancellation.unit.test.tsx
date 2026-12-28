import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import {
  mount,
  press,
  settle,
  type,
  waitFor,
  type Answer,
  type Wire,
} from "../support/trpc-dom.js";
import { PAYMENT_PREVIEW, PAYMENT_ROW } from "../support/payment-draft.js";

const { PaymentDialog } = await import("../../src/features/installments/payment/payment-dialog.js");
const { UndoTreatmentDialog } =
  await import("../../src/features/financial-treatments/undo-treatment-dialog.js");

const id = (tail: string): string => `15300000-0000-4000-8000-0000000009${tail}`;
const OPEN: FinanceInstallmentRow = {
  ...PAYMENT_ROW,
  beneficiaries: [{ studentId: id("01"), fullName: "Ana Lima Prado" }],
};
const SETTLED: FinanceInstallmentRow = {
  ...OPEN,
  installmentId: id("02"),
  sequenceNumber: 2,
  status: "PAID",
  collectibleBalanceCents: 0,
};
const WAIVED: FinanceInstallmentRow = {
  ...SETTLED,
  installmentId: id("03"),
  sequenceNumber: 3,
  status: "WAIVED",
};
const RECEIPT = id("10");
const PART = id("11");
const OTHER_PART = id("12");
const HELD_CENTS = 25_000;
const ASKED_CENTS = 10_000;

const allocation = (part: string, installment: string): object => ({
  id: part,
  installmentId: installment,
  sequenceNumber: 2,
  dueDate: "2026-09-30",
  students: OPEN.beneficiaries,
  kind: "TUITION",
  originalAmountCents: HELD_CENTS,
  availableAmountCents: HELD_CENTS,
});

type Reversal = {
  kind: string;
  allocations: { paymentAllocationId: string; amountCents: number }[];
};
type Server = { reversals: Reversal[]; confirmed: number };

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

/** The settled charge asks for part of its receipt back until that was cancelled. */
function quote(server: Server, installmentId: string): object {
  if (installmentId === SETTLED.installmentId && server.reversals.length === 0)
    return {
      installmentId,
      line: null,
      error: "Mensalidade 2/12: cancele parte do recebimento.",
      guidance: {
        code: "CANCEL_RECEIPTS",
        amountCents: ASKED_CENTS,
        fitsCents: 0,
        receipts: [
          {
            paymentEntryId: RECEIPT,
            paymentAllocationId: PART,
            date: "2026-10-05",
            amountCents: ASKED_CENTS,
          },
        ],
      },
    };
  return {
    ...PAYMENT_PREVIEW[0],
    installmentId,
    line: { ...PAYMENT_PREVIEW[0]?.line, installmentId },
  };
}

/** The negotiation can only go once the receipt it left without room was cancelled. */
function agreement(server: Server): object {
  const blocked = server.reversals.length === 0;
  const receipt = { paymentEntryId: RECEIPT, paymentAllocationId: PART, date: "2026-10-05" };
  return {
    id: id("30"),
    reason: "Prazo combinado",
    actorName: "Secretaria",
    reductionCents: 0,
    sequenceNumber: 2,
    origin: "TUITION",
    effectiveDate: "2026-10-01",
    previousDueDate: "2026-09-30",
    newDueDate: "2026-10-20",
    blocker: blocked ? "Cancele esse recebimento primeiro." : null,
    receiptsToCancel: blocked ? [{ ...receipt, amountCents: HELD_CENTS }] : [],
    balanceAfterCents: blocked ? null : HELD_CENTS,
  };
}

function answering(server: Server): Answer {
  return (path, input) => {
    if (path === "finance.previewPayments") {
      const { items } = input as { items: { installmentId: string }[] };
      return { data: items.map((item) => quote(server, item.installmentId)) };
    }
    if (path === "finance.installments") {
      const rows = [OPEN, SETTLED, WAIVED];
      const counts = { all: rows.length, paid: 1, overdue: 0 };
      const paging = { page: 1, pageSize: 25, pageCount: 1, total: rows.length };
      return { data: { view: "all", rows, counts, ...paging } };
    }
    if (path === "finance.treatmentUndoOptions") return { data: agreement(server) };
    if (path === "finance.paymentReversalOptions")
      return {
        data: {
          paymentEntryId: RECEIPT,
          date: "2026-10-05",
          payerId: OPEN.payer.id,
          payerName: OPEN.payer.name,
          paymentMethodName: "Pix",
          originalAmountCents: HELD_CENTS * 2,
          availableAmountCents: HELD_CENTS * 2,
          unallocatedAmountCents: 0,
          cardFee: null,
          allocations: [
            allocation(PART, SETTLED.installmentId),
            allocation(OTHER_PART, OPEN.installmentId),
          ],
          reversals: [],
        },
      };
    if (path === "finance.studentPayments") return { data: { rows: [], nextCursor: undefined } };
    if (path === "finance.paymentMethods") return { data: [] };
    if (path === "finance.reversePayment") {
      server.reversals.push(input as Reversal);
      return { data: { id: id("20") } };
    }
    if (path === "finance.confirmPayments") server.confirmed += 1;
    return { data: null as Wire };
  };
}

async function open(rows: FinanceInstallmentRow[]): Promise<Server> {
  const server: Server = { reversals: [], confirmed: 0 };
  unmount = await mount(
    <PaymentDialog open rows={rows} onOpenChange={() => {}} onRegistered={() => {}} />,
    answering(server),
  );
  return server;
}
const page = (): string => (document.body.textContent ?? "").replaceAll(/\s/gu, " ");

void it("offers settled charges only to who looks for one, and never waived ones", async () => {
  await open([]);
  await waitFor("the open charges", () => /Mensalidade 1\/12/u.test(page()));
  assert.doesNotMatch(page(), /quitadas/u);
  await settle(() => type('#register-payments input[name="search"]', "Ana"));
  await waitFor("the offer", () => /Mostrar quitadas \(1\)/u.test(page()));
  assert.doesNotMatch(page(), /Mensalidade 2\/12/u);
  await settle(() => press("Mostrar quitadas"));
  assert.match(page(), /Mensalidade 2\/12/u);
  assert.doesNotMatch(page(), /Mensalidade 3\/12/u);
});

void it("cancels what the guidance asks for and goes back to the payment", async () => {
  const server = await open([SETTLED]);
  await waitFor("the guidance", () =>
    /Cancelar R\$ 100,00 do recebimento de 05\/10\/2026/u.test(page()),
  );
  await settle(() => press("Cancelar R$"));
  await waitFor("the receipt", () => /Confirmar cancelamento/u.test(page()));
  await settle(() => press("Confirmar cancelamento"));
  await waitFor("the payment again", () => !/Cancelar R\$|Confirmar cancelamento/u.test(page()));
  assert.equal(server.reversals.length, 1);
  assert.equal(server.reversals[0]?.kind, "CANCELLATION");
  assert.deepEqual(server.reversals[0]?.allocations, [
    { paymentAllocationId: PART, amountCents: ASKED_CENTS },
  ]);
  // The form underneath was not sent along with the one on top of it.
  assert.equal(server.confirmed, 0);
  assert.match(page(), /Registrar R\$ 230,00/u);
});

void it("leads from a negotiation that cannot be undone to the receipt in its way", async () => {
  const server: Server = { reversals: [], confirmed: 0 };
  unmount = await mount(
    <UndoTreatmentDialog
      installmentId={SETTLED.installmentId}
      studentId={id("01")}
      onClose={() => {}}
    />,
    answering(server),
  );
  await waitFor("the receipt in the way", () =>
    /Cancelar R\$ 250,00 do recebimento de 05\/10\/2026/u.test(page()),
  );
  assert.equal(document.querySelector("#undo-treatment-reason"), null);
  await settle(() => press("Cancelar R$"));
  await waitFor("the receipt", () => /Confirmar cancelamento/u.test(page()));
  await settle(() => press("Confirmar cancelamento"));
  await waitFor("the negotiation can go", () =>
    Boolean(document.querySelector("#undo-treatment-reason")),
  );
  assert.deepEqual(server.reversals[0]?.allocations, [
    { paymentAllocationId: PART, amountCents: HELD_CENTS },
  ]);
  assert.doesNotMatch(page(), /Cancele esse recebimento|Cancelar R\$/u);
});
