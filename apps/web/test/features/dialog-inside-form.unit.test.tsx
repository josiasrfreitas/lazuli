import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { ReactElement, ReactNode } from "react";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { mount, press, settle, waitFor } from "../support/trpc-dom.js";
import {
  closePage,
  openPage,
  panel,
  refetch,
  said,
  submit,
} from "../support/student-finance-page.js";
import { studentLedger, tuition } from "../support/student-ledger.js";

const {
  Dialog,
  DialogContent,
  DialogPortal,
  DialogTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetContent,
  SheetPortal,
  SheetTitle,
} = await import("@lazuli/ui");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  await closePage();
});

const inner = (): HTMLFormElement => document.querySelector<HTMLFormElement>("#inner")!;
/** What the browser does with Enter in a field: it presses the form's submit button. */
function enter(form: HTMLFormElement): void {
  const key = { key: "Enter", bubbles: true, cancelable: true };
  const field = form.querySelector("input")!;
  if (field.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", key)))
    form.requestSubmit();
}

/** A form with something open over it that has a form of its own. */
function Nested({
  saved,
  over,
}: {
  saved: string[];
  over: (form: ReactNode) => ReactNode;
}): ReactElement {
  const form = (name: string, children: ReactNode): ReactElement => (
    <form
      id={name}
      onSubmit={(event) => {
        event.preventDefault();
        saved.push(name);
      }}
    >
      {children}
    </form>
  );
  return form(
    "outer",
    over(
      form(
        "inner",
        <>
          <input aria-label="Valor" />
          <button type="submit">Salvar o de dentro</button>
        </>,
      ),
    ),
  );
}

const OVER: Record<string, (form: ReactNode) => ReactNode> = {
  dialog: (form) => (
    <Dialog open>
      <DialogPortal>
        <DialogContent>
          <DialogTitle>Janela</DialogTitle>
          {form}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  ),
  sheet: (form) => (
    <Sheet open>
      <SheetPortal>
        <SheetContent>
          <SheetTitle>Folha</SheetTitle>
          {form}
        </SheetContent>
      </SheetPortal>
    </Sheet>
  ),
  popover: (form) => (
    <Popover open>
      <PopoverTrigger>Abrir</PopoverTrigger>
      <PopoverContent>{form}</PopoverContent>
    </Popover>
  ),
};

for (const [name, over] of Object.entries(OVER))
  void test(`saving a form in a ${name} never saves the one it was opened from`, async () => {
    const saved: string[] = [];
    unmount = await mount(<Nested over={over} saved={saved} />, () => ({ data: null }));
    await settle(() => press("Salvar o de dentro"));
    assert.deepEqual(saved, ["inner"]);
    await settle(() => enter(inner()));
    assert.deepEqual(saved, ["inner", "inner"]);
  });

const CONTRACT = {
  "finance.contractTerms": {
    baseMonthlyAmountCents: 25_000,
    scholarshipPct: 0,
    monthlyAmountCents: 25_000,
    punctualityDiscountPct: 0,
    interestRatePctMonthly: 1,
    fixedLateFeeCents: 0,
    cancellationFeePct: 30,
    tuitionCeilingCents: 25_000,
    maximumDiscountPct: 20,
    standardPunctualityDiscountPct: 0,
    scholarshipAgreement: null,
  },
  "finance.contractRestructureSchedule": {
    orderId: null,
    dueDay: null,
    endsOn: "2027-06-30",
    rows: [],
  },
};
/** The page over a server that only counts what it was asked to write. */
async function page(read: () => StudentLedger): Promise<SaveStudentLedgerInput[]> {
  const sent: SaveStudentLedgerInput[] = [];
  await openPage(read, {
    answers: CONTRACT,
    onWrite: (_path, input) => {
      sent.push(input as SaveStudentLedgerInput);
      return { data: read() };
    },
  });
  return sent;
}
const editorOpen = (): Promise<void> =>
  waitFor(
    "the contract",
    () =>
      said(document.body).includes("Revisar mudanças") &&
      document.querySelector("[role=dialog] form") !== null,
  );
/** By the button and as Enter does. */
async function submitEditor(): Promise<void> {
  const editor = document.querySelector<HTMLFormElement>("[role=dialog] form")!;
  await settle(() => press("Revisar mudanças"));
  await settle(() => editor.requestSubmit());
}

void test("correcting instead of removing leaves the ending behind, and removes nothing", async () => {
  const now = studentLedger([tuition(1, { due: "2027-01-11" })]);
  const sent = await page(() => now);
  await settle(() => press("Encerrar"));
  await settle(() => press("Cadastro errado"));
  assert.equal(said(submit()), "Excluir matrícula");
  await settle(() => press("Corrigir em vez de excluir"));
  await editorOpen();
  // The window is over the enrollment, and the ending is gone from behind it.
  assert.doesNotMatch(said(panel()), /Cadastro errado|Excluir matrícula/u);
  await submitEditor();
  assert.equal(sent.length, 0);
});

void test("a month put off waits while the contract is open, and follows what changed in it", async () => {
  let now = studentLedger([tuition(1, { due: "2027-01-11" }), tuition(2, { due: "2027-02-10" })]);
  const sent = await page(() => now);
  await settle(() => press("Um mês depois"));
  const waiting = said(panel());
  assert.match(waiting, /11\/02\/2027/u);
  const listed = said(document.querySelector("tbody"));
  await settle(() => press("Editar contrato"));
  await editorOpen();
  await submitEditor();
  assert.equal(sent.length, 0);
  // The panel behind has a way of closing too.
  await settle(() =>
    document.querySelector<HTMLElement>("[role=dialog] [aria-label=Fechar]")!.click(),
  );
  await waitFor("the window goes", () => !document.querySelector("[role=dialog]"));
  assert.equal(said(panel()), waiting);
  assert.equal(said(document.querySelector("tbody")), listed);

  // The contract was saved meanwhile, with another amount in the last one.
  now = {
    ...studentLedger([
      tuition(1, { due: "2027-01-11" }),
      tuition(2, { due: "2027-02-10", cents: 24_000 }),
    ]),
  };
  now.version = "two";
  await settle(() => refetch());
  await waitFor("the new amount", () => said(document.querySelector("table")).includes("240,00"));
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.deepEqual(
    sent[0]!.charges.put.map(({ due, cents }) => [due, cents]),
    [
      ["2027-02-11", 25_000],
      ["2027-03-10", 24_000],
    ],
  );
});
