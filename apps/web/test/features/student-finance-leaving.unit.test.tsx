import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { press, settle, type as write, waitFor } from "../support/trpc-dom.js";
import {
  asksToLeave,
  closePage,
  fieldOf,
  fill,
  leavePage,
  openCharge,
  openPage,
  panel,
  said,
} from "../support/student-finance-page.js";
import { OPEN, paid, studentLedger } from "../support/student-ledger.js";

afterEach(closePage);

const CHANGE = "Mudar a cobrança";
const typeChange = async (): Promise<void> => {
  await openCharge("10/02/2027", CHANGE);
  await fill("Valor", "R$ 275,00");
};

for (const { name, open, type } of [
  {
    name: "a refund",
    open: async () => {
      await openCharge("11/01/2027");
      // Left open with something typed, the box is open again by itself.
      if (!said(panel()).includes("Motivo")) await settle(() => press("O dinheiro foi devolvido"));
    },
    type: () => fill("Motivo (opcional)", "Mudou de cidade"),
  },
  {
    name: "a change",
    open: () => openCharge("10/02/2027", "Mudar a cobrança"),
    type: () => fill("Valor", "R$ 275,00"),
  },
  {
    name: "a new charge",
    open: async () => {
      await settle(() => press("Lançar cobrança"));
      await waitFor("the panel", () => said(panel()).includes("Em quantas vezes"));
    },
    type: async () => {
      await settle(() =>
        [...panel().querySelectorAll("button")].find((item) => said(item) === "Outra")!.click(),
      );
      await fill("Descrição", "Passeio");
    },
  },
])
  void test(`loading the page again asks first with ${name} half typed only while it is open`, async () => {
    await openPage(() => studentLedger([paid(2, { due: "2027-01-11" }), OPEN[2]!]));
    await open();
    assert.equal(asksToLeave(), false);
    await type();
    assert.equal(asksToLeave(), true);
    await settle(() => press("Fechar"));
    assert.equal(asksToLeave(), false);
    await open();
    assert.match(said(panel()), /Ficou guardado/u);
    assert.equal(asksToLeave(), true);
    await settle(() => press("Descartar"));
    assert.equal(asksToLeave(), false);
  });

void test("a way money goes back asks only while its box is open", async () => {
  await openPage(() => studentLedger([paid(2, { due: "2027-01-11" }), OPEN[2]!]));
  await openCharge("11/01/2027");
  await settle(() => press("Devolver só uma parte"));
  assert.equal(asksToLeave(), false);
  await fill("Valor devolvido", "3000");
  assert.equal(asksToLeave(), true);
  // The amount waits behind the other box, and loading again would lose it just the same.
  await settle(() => press("O dinheiro foi devolvido"));
  assert.equal(asksToLeave(), true);
  await settle(() => press("O dinheiro foi devolvido"));
  assert.equal(asksToLeave(), false);
  await settle(() => press("Devolver só uma parte"));
  assert.match(fieldOf("Valor devolvido").value, /30,00/u);
  assert.equal(asksToLeave(), true);
});

void test("a change typed and then written back as it was has nothing to lose", async () => {
  await openPage(() => studentLedger());
  await openCharge("10/02/2027", CHANGE);
  const before = fieldOf("Valor").value;
  await fill("Valor", "R$ 275,00");
  assert.equal(asksToLeave(), true);
  await fill("Valor", before);
  assert.equal(asksToLeave(), false);
});

void test("on another screen nothing is asked, and coming back finds what was typed", async () => {
  await openPage(() => studentLedger());
  await typeChange();
  assert.equal(asksToLeave(), true);
  await leavePage();
  assert.equal(asksToLeave(), false);
  await openPage(() => studentLedger());
  assert.equal(asksToLeave(), false);
  await openCharge("10/02/2027");
  assert.match(said(panel()), /Ficou guardado/u);
  assert.match(fieldOf("Valor").value, /275,00/u);
  assert.equal(asksToLeave(), true);
});

void test("a receipt half typed is kept by the browser, so nothing is asked", async () => {
  await openPage(() => studentLedger());
  await openCharge("10/02/2027");
  await fill("Valor recebido", "2500");
  assert.ok(Object.keys(sessionStorage).some((key) => key.startsWith("lazuli:typed:")));
  assert.equal(asksToLeave(), false);
});

/** Chooses it in the field the button opens. */
const attach = (): Promise<void> =>
  settle(() => {
    const input = panel().querySelector<HTMLInputElement>("input[type=file]")!;
    const files = [new File(["%PDF-1.4"], "comprovante.pdf", { type: "application/pdf" })];
    Object.defineProperty(input, "files", { configurable: true, value: files });
    input.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
  });
void test("a proof attached is not kept by the browser, so it asks while the receipt is open", async () => {
  await openPage(() => studentLedger());
  await openCharge("10/02/2027");
  await fill("Valor recebido", "2500");
  assert.equal(asksToLeave(), false);
  await attach();
  assert.match(said(panel()), /comprovante\.pdf/u);
  assert.equal(asksToLeave(), true);
  await settle(() => press("Fechar"));
  assert.equal(asksToLeave(), false);
  await openCharge("10/02/2027");
  assert.match(said(panel()), /comprovante\.pdf/u);
  assert.equal(asksToLeave(), true);
  await settle(() => press("Remover comprovante"));
  assert.equal(asksToLeave(), false);
});

const sheet = (): HTMLElement | null => document.querySelector("[role=dialog] form");
const monthly = (): string =>
  document.querySelector<HTMLInputElement>("#mensalidade")?.value.replaceAll("\u00A0", " ") ?? "";
const openSheet = async (): Promise<void> => {
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => sheet() !== null);
};
const closeSheet = async (): Promise<void> => {
  await settle(() => press("Fechar e guardar"));
  await waitFor("the sheet to close", () => sheet() === null);
};

void test("an enrollment half typed asks only while its sheet is open", async () => {
  await openPage(() => studentLedger());
  await openSheet();
  assert.equal(asksToLeave(), false);
  await settle(() => write("#mensalidade", "31000"));
  assert.equal(asksToLeave(), true);
  await closeSheet();
  assert.equal(asksToLeave(), false);
  await openSheet();
  await waitFor("what was typed", () => monthly() === "R$ 310,00");
  assert.equal(asksToLeave(), true);
});

void test("closing one form goes on asking for the other still open", async () => {
  await openPage(() => studentLedger());
  await typeChange();
  await openSheet();
  await settle(() => write("#mensalidade", "31000"));
  await closeSheet();
  assert.match(fieldOf("Valor").value, /275,00/u);
  assert.equal(asksToLeave(), true);
  await settle(() => press("Fechar"));
  assert.equal(asksToLeave(), false);
});
