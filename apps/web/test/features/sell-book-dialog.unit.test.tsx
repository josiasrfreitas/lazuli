import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import type { AddContractMaterialInput } from "@lazuli/validators";
import { mount, press, settle, waitFor, type Answer } from "../support/trpc-dom.js";

const { SellBookDialog } = await import("../../src/features/students/profile/sell-book-dialog.js");
const { SellBookButton } = await import("../../src/features/students/profile/student-charges.js");
type Target = Parameters<typeof SellBookDialog>[0]["target"];

const stage = {
  id: "22222222-2222-4222-8222-222222222222",
  internalCode: "C2",
  name: "Connect 2",
  sequence: 2,
  trackId: "55555555-5555-4555-8555-555555555555",
  track: { ageGroup: "ADULT", name: "Connect", productLine: { name: "Connect" } },
};
const price = { cashCents: 73_440, version: "a".repeat(64) };
const studentId = "11111111-1111-4111-8111-111111111111";
const payer = { id: "44444444-4444-4444-8444-444444444444", name: "Pagador de teste" };
const contract = {
  id: "33333333-3333-4333-8333-333333333333",
  startsOn: "2026-01-01",
  endsOn: "2026-12-31",
  firstDueDate: null,
  scholarshipPct: 100,
};
const TODAY = "2027-02-10";
const SCHOLARSHIP_NOTE = "A bolsa da mensalidade não vale para o livro.";
const TERM_NOTICE = "Há vencimento fora da vigência do contrato.";

let sent: AddContractMaterialInput[] = [];
let sold: string[] = [];
let unmount: (() => Promise<void>) | undefined;
beforeEach(() => {
  sent = [];
  sold = [];
});
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const answer: Answer = (path, input) => {
  switch (path) {
    case "finance.contractMaterialOptions": {
      return { data: [stage] };
    }
    case "finance.readMaterialPrice": {
      return { data: { adult: price, child: price, cardFeeRates: {} } };
    }
    case "finance.addContractMaterial": {
      sent.push(input as AddContractMaterialInput);
      return { data: { orderId: "order", contractId: null } };
    }
    case "finance.searchContractParties": {
      return { data: { students: [], payers: [] } };
    }
    default: {
      return { data: null };
    }
  }
};

async function open(target: Partial<Target>): Promise<void> {
  unmount = await mount(
    <SellBookDialog
      open
      target={{ contract: null, studentId, payer: null, stageId: stage.id, ...target }}
      books={{ groups: [], planned: [], soldStageIds: [], suggestedStageId: null }}
      today={TODAY}
      onClose={() => {}}
      finalFocus={() => null}
      onSold={({ orderId }) => sold.push(orderId)}
    />,
    answer,
  );
  await waitFor("the form", () => document.querySelector("form") !== null);
}
const submit = (): Promise<void> => settle(() => document.querySelector("form")?.requestSubmit());
const shows = (text: string): boolean => document.body.textContent?.includes(text) ?? false;

void it("sells without a contract, to the payer the student already has", async () => {
  await open({ payer });
  assert.equal(shows("Venda sem contrato"), true);
  await submit();
  await waitFor("the sale", () => sold.length === 1);
  const [sale] = sent;
  assert.equal(sale?.contractId, undefined);
  assert.equal(sale?.studentId, studentId);
  assert.deepEqual(sale?.payer, { mode: "existing", payerId: payer.id });
  assert.equal(sale?.firstDueDate, TODAY);
});

void it("asks who pays when nobody is known", async () => {
  await open({});
  await submit();
  assert.equal(sent.length, 0);
  assert.equal(shows("Escolha o pagador."), true);
});

void it("sells in an ended contract with a full tuition scholarship, saying what each one covers", async () => {
  await open({ contract, payer });
  assert.equal(shows(SCHOLARSHIP_NOTE), true);
  assert.equal(shows(TERM_NOTICE), true);
  assert.equal(document.querySelector('input[name="payerSearch"]'), null);
  await submit();
  await waitFor("the sale", () => sold.length === 1);
  assert.equal(sent[0]?.contractId, contract.id);
  assert.equal(sent[0]?.studentId, undefined);
  assert.equal(sent[0]?.material.scholarshipPct, undefined);
});

void it("does not speak of dates or scholarship when there is nothing to say", async () => {
  await open({ contract: { ...contract, endsOn: "2027-12-31", scholarshipPct: 0 } });
  assert.equal(shows(SCHOLARSHIP_NOTE), false);
  assert.equal(shows(TERM_NOTICE), false);
});

void it("offers the sale to a student without any charge", async () => {
  let started = 0;
  type State = Parameters<typeof SellBookButton>[0]["state"];
  const state = { summary: { data: {} }, books: { data: {} } } as object as State;
  unmount = await mount(<SellBookButton state={state} onSell={() => (started += 1)} />, answer);
  await settle(() => press("Vender livro"));
  assert.equal(started, 1);
});
