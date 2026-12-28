import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { ReactElement, ReactNode } from "react";
import type { SaveStudentLedgerInput } from "@lazuli/validators";
import { mount, press, settle, waitFor } from "../support/trpc-dom.js";
import { closePage, openPage, panel, said, submit } from "../support/student-finance-page.js";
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
  if (field.dispatchEvent(new window.KeyboardEvent("keydown", key))) form.requestSubmit();
}

/** A form with something open over it that has a form of its own. */
function Nested({ saved, over }: { saved: string[]; over: (form: ReactNode) => ReactNode }) {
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

void test("correcting instead of removing leaves the ending behind, and removes nothing", async () => {
  const now = studentLedger([tuition(1, "2027-01-11")]);
  const sent: SaveStudentLedgerInput[] = [];
  await openPage(() => now, {
    answers: {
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
    },
    onWrite: (_path, input) => {
      sent.push(input as SaveStudentLedgerInput);
      return { data: now };
    },
  });
  await settle(() => press("Encerrar"));
  await settle(() => press("Cadastro errado"));
  assert.equal(said(submit()), "Excluir matrícula");
  await settle(() => press("Corrigir em vez de excluir"));
  await waitFor("the contract", () => said(document.body).includes("Revisar mudanças"));
  // The window is over the enrollment, and the ending is gone from behind it.
  assert.doesNotMatch(said(panel()), /Cadastro errado|Excluir matrícula/u);
  const editor = document.querySelector<HTMLFormElement>("[role=dialog] form")!;
  await settle(() => press("Revisar mudanças"));
  await settle(() => editor.requestSubmit());
  assert.equal(sent.length, 0);
});
