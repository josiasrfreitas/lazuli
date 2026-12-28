import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { FinanceInstallmentRow, PaymentOperationInput } from "@lazuli/validators";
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

const { InstallmentsPage } = await import("../../src/features/installments/installments-page.js");
const { PaymentDialog } = await import("../../src/features/installments/payment/payment-dialog.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const person = (digit: string, name: string): FinanceInstallmentRow => ({
  ...PAYMENT_ROW,
  installmentId: `15300000-0000-4000-8000-0000000001${digit}`,
  orderId: `15300000-0000-4000-8000-0000000002${digit}`,
  payer: { id: `15300000-0000-4000-8000-0000000003${digit}`, name: `Responsável de ${name}` },
  beneficiaries: [{ studentId: `15300000-0000-4000-8000-0000000004${digit}`, fullName: name }],
});
const ANA = person("01", "Ana Lima Prado");
const BIA = person("02", "Bia Reis Campos");
const METHODS = [
  { id: "pix", code: "PIX", name: "Pix", allowsExternalInstallments: false },
  { id: "cash", code: "CASH", name: "Dinheiro", allowsExternalInstallments: false },
];

type Server = {
  sent: PaymentOperationInput[];
  refused: string[];
  signedOut: boolean;
  paid: Set<string>;
};
const newServer = (): Server => ({ sent: [], refused: [], signedOut: false, paid: new Set() });
function answering(server: Server): Answer {
  return (path, input) => {
    if (server.signedOut && path === "finance.confirmPayments")
      server.refused.push((input as PaymentOperationInput).operationId);
    if (server.signedOut) return { refused: "Sessão ausente.", code: "UNAUTHORIZED" };
    if (path === "finance.paymentMethods") return { data: METHODS };
    if (path === "finance.previewPayments")
      return { data: quotes(input as Parameters<typeof quotes>[0]) };
    if (path === "finance.confirmPayments") {
      const command = input as PaymentOperationInput;
      server.sent.push(command);
      for (const receipt of command.receipts)
        for (const line of receipt.allocations) server.paid.add(line.installmentId);
      return { data: command.receipts.map((receipt) => ({ id: receipt.commandId })) };
    }
    if (path === "finance.installments") return { data: listing(server, input) };
    return { data: null };
  };
}
const quotes = ({ items }: { items: { installmentId: string }[] }): Wire =>
  items.map(({ installmentId }) => ({
    ...PAYMENT_PREVIEW[0],
    installmentId,
    line: { ...PAYMENT_PREVIEW[0]?.line, installmentId },
  }));
function listing(server: Server, input: Wire): Wire {
  const { search = "" } = input as { search?: string };
  const rows = [ANA, BIA].filter(
    (row) =>
      !server.paid.has(row.installmentId) &&
      row.beneficiaries[0]!.fullName.toLowerCase().includes(search.toLowerCase()),
  );
  const counts = { all: rows.length, paid: 0, overdue: 0 };
  return { view: "all", rows, page: 1, pageSize: 25, pageCount: 1, total: rows.length, counts };
}

const router = {
  push: () => {},
  replace: () => {},
  prefetch: () => {},
  back: () => {},
  forward: () => {},
  refresh: () => {},
};
async function openPage(server = newServer()): Promise<Server> {
  unmount = await mount(
    <AppRouterContext.Provider value={router}>
      <NuqsTestingAdapter>
        <InstallmentsPage />
      </NuqsTestingAdapter>
    </AppRouterContext.Provider>,
    answering(server),
  );
  await waitFor("the list", () => document.querySelectorAll("tbody [role=checkbox]").length === 2);
  return server;
}
async function openDialog(): Promise<{ server: Server; closed: () => boolean; names: string[] }> {
  const server = newServer();
  const names: string[] = [];
  let closed = false;
  unmount = await mount(
    <PaymentDialog
      open
      rows={[ANA]}
      onOpenChange={(open) => {
        closed = !open;
      }}
      onRegistered={(payment) => names.push(...payment.names)}
    />,
    answering(server),
  );
  await ready();
  return { server, closed: () => closed, names };
}
const dialog = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="dialog-content"]:not([data-ending-style])');
const text = (): string => (dialog()?.textContent ?? "").replaceAll(/\s/gu, " ");
const ready = (): Promise<void> =>
  waitFor("a quoted payment", () => /Registrar R\$ [\d.,]+/u.test(text()) && !busy());
const busy = (): boolean =>
  document.querySelector('#register-payments button[type="submit"]:disabled') !== null;
const tick = (index: number): Promise<void> =>
  settle(() => document.querySelectorAll<HTMLElement>("tbody [role=checkbox]")[index]?.click());
const pay = (): Promise<void> =>
  settle(() => document.querySelector<HTMLFormElement>("#register-payments")?.requestSubmit());
const escape = (): Promise<void> =>
  settle(() =>
    (document.activeElement ?? document.body).dispatchEvent(
      new globalThis.window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
/** The selection bar comes after the button at the top of the page. */
const openSelected = async (): Promise<void> => {
  await settle(() =>
    [...document.querySelectorAll("button")]
      .findLast((button) => button.textContent?.includes("Receber"))
      ?.click(),
  );
  await ready();
};

void it("starts the next payment without the person of the cancelled one", async () => {
  await openPage();
  await tick(0);
  await openSelected();
  assert.match(text(), /Ana Lima Prado/);
  await settle(() => press("Cancelar"));
  await waitFor("the dialog to close", () => dialog() === null);
  await tick(0);
  await tick(1);
  await openSelected();
  assert.match(text(), /Bia Reis Campos/);
  assert.doesNotMatch(text(), /Ana Lima/);
});

void it("goes on to the next person with the date and method kept", async () => {
  const server = await openPage();
  await tick(0);
  await openSelected();
  await settle(() => type('input[name="date"]', "28/09/2026"));
  await settle(() => press("Dinheiro"));
  await ready();
  await pay();
  await waitFor("the next payment", () => document.querySelector('input[name="search"]') !== null);
  assert.equal(server.sent.length, 1);
  const status = [...(dialog()?.querySelectorAll('[role="status"]') ?? [])]
    .map((item) => item.textContent?.replaceAll(/\s/gu, " "))
    .join(" ");
  assert.match(status, /Ana Lima Prado, R\$ 230,00/);
  assert.equal(document.querySelector('input[name^="received-"]'), null);
  assert.equal(document.querySelector<HTMLInputElement>('input[name="date"]')?.value, "28/09/2026");
  assert.match(dialog()?.querySelector('[aria-pressed="true"]')?.textContent ?? "", /Dinheiro/);
  assert.equal((document.activeElement as HTMLInputElement).name, "search");
});

void it("adds nothing from the list of the previous search", async () => {
  await openPage();
  await settle(() => press("Receber"));
  await waitFor("the open charges", () => /Ana Lima Prado/.test(text()));
  // Same turn: the answer to the new search has not arrived.
  const { act } = await import("react");
  act(() => type('#register-payments input[name="search"]', "Bia"));
  act(() => press("Mensalidade 1/12"));
  assert.equal(document.querySelector('input[name^="received-"]'), null);
  await waitFor("the new result", () => !/Ana Lima Prado/.test(text()));
  await settle(() => press("Mensalidade 1/12"));
  const amount = `received-${BIA.installmentId}`;
  await waitFor("the field of the new one", () =>
    Boolean(document.activeElement?.getAttribute("name")?.includes(amount)),
  );
});

void it("asks for the login, keeps the draft and sends the very same payment again", async () => {
  const { server, names } = await openDialog();
  await settle(() => type('input[name="date"]', "28/09/2026"));
  await ready();
  server.signedOut = true;
  await pay();
  assert.match(text(), /sessão expirou/u);
  assert.doesNotMatch(text(), /Verificar registro/);
  assert.equal(document.querySelector<HTMLInputElement>('input[name="date"]')?.value, "28/09/2026");
  assert.equal(server.sent.length, 0);
  server.signedOut = false;
  await settle(() => press("Já entrei"));
  await ready();
  assert.notEqual(document.activeElement, document.body);
  await pay();
  await waitFor("the registration", () => names.length > 0);
  assert.equal(server.sent.length, 1);
  assert.deepEqual(server.refused, [server.sent[0]?.operationId]);
  assert.deepEqual(names, ["Ana Lima Prado"]);
});

void it("asks before Esc throws away what was typed, and only then", async () => {
  const { closed } = await openDialog();
  await settle(() => type('input[name="date"]', "28/09/2026"));
  await escape();
  assert.equal(closed(), false);
  assert.match(text(), /Descartar este pagamento\?/);
  await settle(() => press("Continuar preenchendo"));
  assert.equal(document.querySelector<HTMLInputElement>('input[name="date"]')?.value, "28/09/2026");
  await escape();
  await settle(() => press("Descartar e fechar"));
  assert.equal(closed(), true);
});

void it("closes at once when nothing was typed", async () => {
  const { closed } = await openDialog();
  await escape();
  assert.equal(closed(), true);
});
