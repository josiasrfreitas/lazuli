import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { createRef, useState, type ReactElement } from "react";
import type { SupplierPaymentInput } from "@lazuli/validators";
import type { Payable } from "../../src/features/expenses/use-supplier-payment-registration.js";
import {
  mount,
  press,
  settle,
  type,
  waitFor,
  type Answer,
  type Wire,
} from "../support/trpc-dom.js";

const { SupplierPaymentDialog } =
  await import("../../src/features/expenses/supplier-payment-dialog.js");

const row = (digit: string, supplier: string): Payable => ({
  id: `15300000-0000-4000-8000-00000000010${digit}`,
  expenseId: `purchase-${digit}`,
  supplierId: `vendor-${supplier}`,
  supplier,
  reason: "Reparo",
  amountCents: 100_000,
  openCents: 100_000,
  hasPaymentHistory: false,
  recurring: false,
  dueDate: "2026-11-20",
  competence: "2026-10-01",
});
const REPAIR = row("1", "Oficina");
const PAPER = row("2", "Papelaria");
const METHODS = [
  { code: "PIX", name: "Pix" },
  { code: "CASH", name: "Dinheiro" },
];

/** "lost" is registered and its answer never reaches the screen; "unsent" never got there. */
type Refusal = { refused: string; code: "CONFLICT" | "UNAUTHORIZED" | "BAD_REQUEST" };
type Outcome = "lost" | "unsent" | "saved" | Refusal;
type Screen = {
  sent: SupplierPaymentInput[];
  paid: number[];
  notices: string[];
  /** What the server has open now, by installment. */
  open: Map<string, number>;
  balancesDown: boolean;
};
let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

async function open(outcomes: Outcome[]): Promise<Screen> {
  const screen: Screen = {
    sent: [],
    paid: [],
    notices: [],
    open: new Map([REPAIR, PAPER].map((item) => [item.id, item.openCents])),
    balancesDown: false,
  };
  const answer: Answer = (path, input) => {
    if (path === "finance.paymentMethods") return { data: METHODS };
    if (path === "finance.supplierPaymentHistory") return { data: [] };
    if (path === "finance.payables") return balances(screen, input);
    if (path !== "finance.recordSupplierPayment") return { data: null };
    return record(screen, { command: input as SupplierPaymentInput, outcomes });
  };
  unmount = await mount(<Selection screen={screen} />, answer);
  return screen;
}

function record(
  screen: Screen,
  { command, outcomes }: { command: SupplierPaymentInput; outcomes: Outcome[] },
): ReturnType<Answer> {
  const repeated = screen.sent.some(({ paymentId }) => paymentId === command.paymentId);
  screen.sent.push(command);
  const outcome = outcomes[screen.sent.length - 1] ?? "unsent";
  if (typeof outcome === "object") return outcome;
  if (!repeated && outcome !== "unsent")
    for (const { installmentId, amountCents } of command.allocations)
      screen.open.set(installmentId, screen.open.get(installmentId)! - amountCents);
  if (outcome !== "saved") throw new Error("answer lost");
  return { data: { id: command.paymentId } };
}

function balances(screen: Screen, input: Wire): ReturnType<Answer> {
  if (screen.balancesDown) return { refused: "Sem leitura." };
  const { expenseId } = input as { expenseId: string };
  const rows = [REPAIR, PAPER].filter((item) => item.expenseId === expenseId);
  return { data: { rows: rows.map((item) => ({ ...item, openCents: screen.open.get(item.id) })) } };
}

/** Holds the reading of the balances until it is let go. */
function holdBalances(): () => void {
  const answered = globalThis.fetch;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalThis.fetch = async (target, init) => {
    const url = target instanceof Request ? target.url : target.toString();
    if (url.includes("finance.payables")) await held;
    return answered(target, init);
  };
  return () => release?.();
}

function Selection({ screen }: { screen: Screen }): ReactElement {
  const [rows, setRows] = useState([REPAIR]);
  return (
    <>
      <button onClick={() => setRows([PAPER])}>Só papelaria</button>
      <button onClick={() => setRows([REPAIR])}>Só oficina</button>
      <SupplierPaymentDialog
        rows={rows}
        onPaid={(total) => screen.paid.push(total)}
        onConflict={(message) => screen.notices.push(message)}
        successFocus={createRef()}
      />
    </>
  );
}

const dialog = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="dialog-content"]:not([data-ending-style])');
const text = (): string => (dialog()?.textContent ?? "").replaceAll(/\s/gu, " ");
const asksToRepeat = (): boolean => /pode já estar registrado/u.test(text());

async function openDialog(): Promise<void> {
  await settle(() => press("Registrar pagamento"));
  await waitFor("the dialog", () => /Pix/u.test(text()));
}
async function close(): Promise<void> {
  await settle(() => press("Fechar"));
  await waitFor("the dialog to close", () => dialog() === null);
}
async function pay(id: string, amount: string): Promise<void> {
  await settle(() => type(`[name="valor-${id}"]`, amount));
  await settle(() => press("Pix"));
  await settle(() => press("Confirmar pagamento"));
}
async function loseAnswer(): Promise<void> {
  await openDialog();
  await pay(REPAIR.id, "400,00");
  await waitFor("the question", asksToRepeat);
}

void it("repeats the very same payment after the dialog is closed and reopened", async () => {
  const { sent, paid } = await open(["lost", "saved"]);
  await loseAnswer();
  await close();
  await openDialog();
  assert.match(text(), /Oficina.*Reparo.*R\$ 400,00.*Pix · R\$ 400,00/u);
  await settle(() => press("Repetir este pagamento"));
  await waitFor("the registration", () => paid.length === 1);
  assert.equal(sent.length, 2);
  assert.equal(sent[0]?.allocations[0]?.amountCents, 40_000);
  assert.deepEqual(sent[1], sent[0]);
  assert.deepEqual(paid, [40_000]);
  await openDialog();
  assert.equal(asksToRepeat(), false);
});

void it("offers the repetition at once, in place of the form", async () => {
  const { sent } = await open(["lost", "lost", "saved"]);
  await loseAnswer();
  assert.equal(document.querySelector('[name="paidOn"]'), null);
  assert.equal(document.activeElement?.textContent, "Repetir este pagamento");
  await settle(() => press("Repetir este pagamento"));
  await waitFor("the second lost answer", () => sent.length === 2 && asksToRepeat());
  await settle(() => press("Repetir este pagamento"));
  await waitFor("the third send", () => sent.length === 3);
  assert.deepEqual(new Set(sent.map(({ paymentId }) => paymentId)).size, 1);
});

void it("keeps the request for the proof with the payment it repeats", async () => {
  await open(["lost", "saved"]);
  await openDialog();
  await settle(() => document.querySelector<HTMLElement>("form [role=checkbox]")?.click());
  await pay(REPAIR.id, "400,00");
  await waitFor("the question", asksToRepeat);
  await close();
  await openDialog();
  await settle(() => press("Repetir este pagamento"));
  await waitFor("the proof dialog", () => /comprovante/iu.test(text()));
  assert.match(text(), /R\$ 400,00/u);
});

void it("shows the history of the installment before anything is sent again", async () => {
  const { sent } = await open(["lost"]);
  await loseAnswer();
  await settle(() => press("Histórico"));
  await waitFor("the history", () => /Histórico de pagamentos/u.test(document.body.textContent));
  assert.match(document.body.textContent, /Nenhum pagamento/u);
  assert.equal(sent.length, 1);
});

void it("gives a new id to a different payment, even of the same amount", async () => {
  const { sent, paid } = await open(["lost", "saved"]);
  await loseAnswer();
  await settle(() => press("Registrar outro pagamento"));
  assert.equal(document.activeElement?.getAttribute("name"), `valor-${REPAIR.id}`);
  await pay(REPAIR.id, "400,00");
  await waitFor("the registration", () => paid.length === 1);
  assert.equal(sent[1]?.allocations[0]?.amountCents, 40_000);
  assert.notEqual(sent[1]?.paymentId, sent[0]?.paymentId);
  await openDialog();
  assert.equal(asksToRepeat(), false);
});

void it("asks again when the different payment was opened but never sent", async () => {
  await open(["lost"]);
  await loseAnswer();
  await settle(() => press("Registrar outro pagamento"));
  assert.equal(asksToRepeat(), false);
  await settle(() => press("Cancelar"));
  await waitFor("the dialog to close", () => dialog() === null);
  await openDialog();
  assert.equal(asksToRepeat(), true);
});

void it("leaves another supplier free and still remembers the first", async () => {
  const { sent, paid } = await open(["lost", "saved", "saved"]);
  await loseAnswer();
  await close();
  await settle(() => press("Só papelaria"));
  await openDialog();
  assert.equal(asksToRepeat(), false);
  await pay(PAPER.id, "100,00");
  await waitFor("the other registration", () => paid.length === 1);
  await settle(() => press("Só oficina"));
  await openDialog();
  await settle(() => press("Repetir este pagamento"));
  await waitFor("the repetition", () => paid.length === 2);
  assert.deepEqual(sent[2], sent[0]);
});

void it("forgets the payment the server says it does not have", async () => {
  const refused = "O valor excede o saldo atual.";
  const { notices } = await open(["lost", { refused, code: "CONFLICT" }]);
  await loseAnswer();
  await settle(() => press("Repetir este pagamento"));
  await waitFor("the notice", () => notices.length === 1);
  assert.deepEqual(notices, [refused]);
  await openDialog();
  assert.equal(asksToRepeat(), false);
});

void it("still remembers it when the repetition is refused for lack of a session", async () => {
  const { sent } = await open(["lost", { refused: "Sessão ausente.", code: "UNAUTHORIZED" }]);
  await loseAnswer();
  await settle(() => press("Repetir este pagamento"));
  await waitFor("the refusal", () => sent.length === 2);
  await close();
  await openDialog();
  assert.equal(asksToRepeat(), true);
});

const amount = (): HTMLInputElement =>
  document.querySelector<HTMLInputElement>(`[name="valor-${REPAIR.id}"]`)!;
const shown = (): string => amount().value.replaceAll(/\s/gu, " ");
const submit = (): HTMLButtonElement =>
  document.querySelector<HTMLButtonElement>('form button[type="submit"]')!;

void it("starts a different payment from the balance left by the one without an answer", async () => {
  const { sent, paid } = await open(["lost", "lost", "saved"]);
  await openDialog();
  await pay(REPAIR.id, "100,00");
  await waitFor("the question", asksToRepeat);
  await settle(() => press("Registrar outro pagamento"));
  await waitFor("the balance after the first", () => shown() === "R$ 900,00");
  assert.match(text(), /Em aberto R\$ 900,00/u);
  await pay(REPAIR.id, "100,00");
  await waitFor("the question again", asksToRepeat);
  await settle(() => press("Registrar outro pagamento"));
  await waitFor("the balance after the second", () => shown() === "R$ 800,00");
  await settle(() => type(`[name="valor-${REPAIR.id}"]`, "100,00"));
  assert.match(text(), /Saldo após pagamento\s?R\$ 700,00/u);
  await settle(() => press("Pix"));
  await settle(() => press("Confirmar pagamento"));
  await waitFor("the registration", () => paid.length === 1);
  assert.equal(new Set(sent.map(({ paymentId }) => paymentId)).size, 3);
});

void it("waits for the current balance before a different payment can be confirmed", async () => {
  const { sent } = await open(["lost"]);
  await loseAnswer();
  const release = holdBalances();
  await settle(() => press("Registrar outro pagamento"));
  assert.equal(submit().disabled, true);
  assert.equal(submit().textContent, "Carregando saldo…");
  assert.equal(shown(), "");
  assert.doesNotMatch(text(), /R\$ [1-9]/u);
  await settle(() => document.querySelector("form")?.requestSubmit());
  assert.equal(sent.length, 1);
  await settle(release);
  await waitFor("the balance", () => shown() === "R$ 600,00");
  assert.equal(submit().disabled, false);
  assert.equal(submit().textContent, "Confirmar pagamento");
  assert.equal(document.activeElement, amount());
});

void it("offers to read the balance again when it does not load", async () => {
  const screen = await open(["lost"]);
  await loseAnswer();
  screen.balancesDown = true;
  await settle(() => press("Registrar outro pagamento"));
  await waitFor("the failure", () => /Não foi possível carregar o saldo atual/u.test(text()));
  assert.equal(submit().disabled, true);
  assert.equal(shown(), "");
  screen.balancesDown = false;
  await settle(() => press("Tentar de novo"));
  await waitFor("the balance", () => shown() === "R$ 600,00");
  assert.equal(submit().disabled, false);
});

void it("says there is nothing left when the payment without an answer settled it", async () => {
  await open(["lost"]);
  await openDialog();
  await pay(REPAIR.id, "1000,00");
  await waitFor("the question", asksToRepeat);
  await settle(() => press("Registrar outro pagamento"));
  await waitFor("the notice", () => /Não há mais saldo em aberto/u.test(text()));
  assert.equal(submit().disabled, true);
});

void it("keeps reading the balance after a later payment is refused", async () => {
  await open(["lost", "unsent", { refused: "Forma indisponível.", code: "BAD_REQUEST" }]);
  await loseAnswer();
  await settle(() => press("Registrar outro pagamento"));
  await waitFor("the balance", () => shown() === "R$ 600,00");
  await pay(REPAIR.id, "100,00");
  await waitFor("the question again", asksToRepeat);
  await settle(() => press("Repetir este pagamento"));
  await waitFor("the form with the refusal", () => /Forma indisponível/u.test(text()));
  await waitFor("the balance again", () => shown() === "R$ 600,00");
});
