import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NOTHING_SETTLED } from "@lazuli/domain/student-ledger";
import type { SaveStudentLedgerInput } from "@lazuli/validators";
import { settle, waitFor } from "../support/trpc-dom.js";
import {
  closePage,
  fieldOf,
  fill,
  openCharge,
  openPage,
  panel,
  said,
  submit,
} from "../support/student-finance-page.js";
import { OPEN, TODAY, paid, studentLedger, tuition } from "../support/student-ledger.js";

// 30 days late: R$ 5,00 of late fee and R$ 2,50 of interest over R$ 250,00.
const LATE = "26/11/2026";
const AMOUNT = "Valor recebido";
const FEE = "Multa";
const INTEREST = "Juros de 30 dias";
const QUESTION = /O que é esse valor a mais/u;
const valueOf = (label: string): string => fieldOf(label).value.replaceAll("\u00A0", " ");
const figures = (): string[] => [AMOUNT, FEE, INTEREST].map((label) => valueOf(label));
const text = (): string => said(panel());
const choose = (name: string): Promise<void> =>
  settle(() => {
    const found = [...panel().querySelectorAll("button")].find((item) => said(item).includes(name));
    assert.ok(found, name);
    found.click();
  });
const pressed = (): string[] =>
  [...panel().querySelectorAll("button[aria-pressed=true]")]
    .map((item) => said(item))
    .filter((item) => item.includes("R$"));
afterEach(closePage);

void test("the amount with fees is a sum with its parts, and nothing is asked", async () => {
  await openPage(() => studentLedger());
  await openCharge(LATE);
  assert.match(text(), /R\$ 250,00 \+ multa \+ juros de 30 dias = R\$ 257,50/u);
  assert.doesNotMatch(text(), QUESTION);
  await fill(INTEREST, "1000");
  assert.deepEqual(figures(), ["R$ 265,00", "R$ 5,00", "R$ 10,00"]);
  assert.deepEqual(pressed(), ["Com encargosR$ 265,00"]);
  assert.match(text(), /= R\$ 265,00/u);
  assert.doesNotMatch(text(), QUESTION);
  await choose("Sem encargos");
  assert.equal(valueOf(AMOUNT), "R$ 250,00");
  assert.match(text(), /Ficam perdoados\. Cobrar à parte/u);
  await choose("Com encargos");
  assert.deepEqual(figures(), ["R$ 265,00", "R$ 5,00", "R$ 10,00"]);
  await choose("Usar R$ 2,50");
  assert.equal(valueOf(AMOUNT), "R$ 257,50");
});

void test("without late fee or interest the two fields stay, and the rest is forgiven", async () => {
  await openPage(() => studentLedger());
  await openCharge(LATE);
  await fill(FEE, "0");
  await fill(INTEREST, "0");
  assert.deepEqual(figures(), ["R$ 250,00", "R$ 0,00", "R$ 0,00"]);
  assert.match(text(), /Ficam perdoados/u);
  assert.equal(submit().disabled, false);
});

void test("what was typed stays when the day changes, with the new suggestion beside", async () => {
  await openPage(() => studentLedger());
  await openCharge(LATE);
  await fill(INTEREST, "1000");
  await fill("Dia em que entrou", "11/12/2026");
  assert.equal(valueOf("Juros de 15 dias"), "R$ 10,00");
  assert.equal(valueOf(AMOUNT), "R$ 265,00");
  assert.match(text(), /Usar R\$ 1,25/u);
  assert.doesNotMatch(text(), QUESTION);
});

void test("an amount typed by hand rules, and fees beyond it are never cut in silence", async () => {
  await openPage(() => studentLedger());
  await openCharge(LATE);
  await fill(AMOUNT, "27000");
  assert.match(text(), QUESTION);
  await fill(FEE, "1500");
  assert.deepEqual(figures(), ["R$ 270,00", "R$ 15,00", "R$ 5,00"]);
  await fill(FEE, "3000");
  assert.deepEqual(figures(), ["R$ 270,00", "R$ 30,00", "R$ 0,00"]);
  assert.match(text(), /Entraram R\$ 270,00: cabem até R\$ 20,00 de multa e juros/u);
  assert.equal(submit().disabled, true);
  await choose("Receber R$ 280,00");
  assert.deepEqual(figures(), ["R$ 280,00", "R$ 30,00", "R$ 0,00"]);
  assert.doesNotMatch(text(), QUESTION);
  assert.equal(submit().disabled, false);
});

void test("late fee and interest are saved as they were typed", async () => {
  const sent: SaveStudentLedgerInput[] = [];
  await openPage(() => studentLedger(), {
    onWrite: (path, input) => {
      if (path === "finance.saveStudentLedger") sent.push(input as SaveStudentLedgerInput);
      return { data: studentLedger() };
    },
  });
  await openCharge(LATE);
  await fill(FEE, "300");
  await fill(INTEREST, "1000");
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length > 0);
  const [charge] = sent[0]!.charges.put;
  assert.equal(charge?.receipts[0]?.cents, 26_300);
  assert.deepEqual([charge?.settled?.lateFee, charge?.settled?.interest], [300, 1000]);
});

void test("a correction opens with the late fee and the interest that were recorded", async () => {
  const [receipt] = paid(1, { due: TODAY }).receipts;
  const late = tuition(1, {
    due: "2026-11-26",
    receipts: [{ ...receipt!, cents: 26_200 }],
    settled: { punctual: 0, lateFee: 200, interest: 1000, forgiven: 0, excess: 0, pending: 0 },
  });
  await openPage(() => studentLedger([late, ...OPEN.slice(1)]));
  await openCharge(LATE);
  await choose("Corrigir");
  assert.deepEqual(figures(), ["R$ 262,00", "R$ 2,00", "R$ 10,00"]);
  await fill(FEE, "500");
  assert.equal(valueOf(AMOUNT), "R$ 265,00");
  assert.equal(submit().disabled, false);
  await fill(INTEREST, "700");
  assert.match(text(), /retire o recebimento e registre de novo/u);
  assert.equal(submit().disabled, true);
});

const AGREE = /Combinar assim nas próximas parcelas/u;
const agreeBox = (): HTMLElement | undefined =>
  [...panel().querySelectorAll("label")]
    .find((item) => AGREE.test(said(item)))
    ?.querySelector<HTMLElement>("[role=checkbox]") ?? undefined;
const isChecked = (): string | null | undefined => agreeBox()?.getAttribute("aria-checked");
async function saveSeen(work: () => Promise<void>): Promise<SaveStudentLedgerInput> {
  const sent: SaveStudentLedgerInput[] = [];
  await openPage(() => studentLedger(), {
    onWrite: (path, input) => {
      if (path === "finance.saveStudentLedger") sent.push(input as SaveStudentLedgerInput);
      return { data: studentLedger() };
    },
  });
  await openCharge(LATE);
  await work();
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length > 0);
  return sent[0]!;
}

void test("fees typed are only for this time until somebody agrees on them", async () => {
  const { charges, text: did } = await saveSeen(async () => {
    assert.doesNotMatch(text(), AGREE);
    await fill(INTEREST, "1000");
    assert.match(
      text(),
      /Combinar assim nas próximas parcelas: multa de R\$ 5,00 \(2%\) e juros de R\$ 10,00 \(4%\) por mês/u,
    );
    assert.match(text(), /Sem marcar, vale só desta vez/u);
    assert.equal(isChecked(), "false");
  });
  assert.equal(charges.put.length, 1);
  assert.doesNotMatch(did, /Combinado/u);
});

void test("agreed, the installments to come take them and the effect is said before", async () => {
  const {
    charges,
    enrollments,
    text: did,
  } = await saveSeen(async () => {
    await fill(INTEREST, "1000");
    await settle(() => agreeBox()!.click());
    assert.equal(isChecked(), "true");
    assert.match(text(), /Mudam 2 parcelas a vencer, até 10\/02\/2027/u);
    assert.match(text(), /a de 11\/01\/2027 passa de R\$ 257,50 para R\$ 265,00/u);
    assert.match(text(), /As vencidas, as de outro valor ou condição e o contrato não mudam/u);
  });
  // The late fee is as it was agreed, so it is not written again.
  const own = { interest: 1000 };
  assert.deepEqual(
    charges.put.map((row) => [row.due, row.own]),
    [
      ["2026-11-26", {}],
      ["2027-01-11", own],
      ["2027-02-10", own],
    ],
  );
  assert.deepEqual(enrollments.put, []);
  assert.match(did.replaceAll("\u00A0", " "), /Combinado multa de R\$ 5,00 e juros de R\$ 10,00/u);
});

void test("what cannot be agreed is not offered, and another choice clears the answer", async () => {
  await openPage(() => studentLedger());
  await openCharge(LATE);
  await fill(FEE, "0");
  assert.match(text(), /juros de R\$ 2,50 \(1%\) por mês, sem multa/u);
  await fill(INTEREST, "0");
  assert.doesNotMatch(text(), AGREE);
  await choose("Usar R$ 5,00");
  await fill(INTEREST, "10000");
  assert.doesNotMatch(text(), AGREE);
  await fill(FEE, "800");
  assert.match(text(), /os juros seguem o que já estava combinado/u);
  await settle(() => agreeBox()!.click());
  assert.equal(isChecked(), "true");
  await choose("Sem encargos");
  assert.doesNotMatch(text(), AGREE);
  await choose("Com encargos");
  assert.equal(isChecked(), "false");
});

void test("an amount typed by hand agrees on nothing, and the fees typed over it can", async () => {
  await openPage(() => studentLedger());
  await openCharge(LATE);
  await fill(AMOUNT, "27000");
  assert.doesNotMatch(text(), AGREE);
  await fill(FEE, "1500");
  assert.match(text(), /multa de R\$ 15,00 \(6%\) e juros de R\$ 5,00 \(2%\) por mês/u);
});

void test("a loose charge has no next ones to agree on", async () => {
  const [first, ...others] = OPEN;
  const free = { ...first!, kind: "OTHER" as const, own: { lateFee: 500, interest: 250 } };
  await openPage(() => studentLedger([free, ...others]));
  await openCharge(LATE);
  assert.doesNotMatch(text(), AGREE);
});

void test("another price or other fees are not reached, and without any left nothing is offered", async () => {
  const [late, next, last] = OPEN;
  const dearer = { ...next!, cents: 30_000 };
  await openPage(() => studentLedger([late!, dearer, last!]));
  await openCharge(LATE);
  await fill(INTEREST, "1000");
  await settle(() => agreeBox()!.click());
  assert.match(text(), /Só a parcela de 10\/02\/2027 muda/u);
  await closePage();
  await openPage(() => studentLedger([late!, dearer, { ...last!, own: { lateFee: 0 } }]));
  await openCharge(LATE);
  await fill(INTEREST, "1000");
  assert.doesNotMatch(text(), AGREE);
});

/** Received with fees agreed for the next two; the last one got another due date since then. */
function agreedLedger(): ReturnType<typeof studentLedger> {
  const [late, next, last] = OPEN as [(typeof OPEN)[0], (typeof OPEN)[0], (typeof OPEN)[0]];
  const own = { lateFee: 500, interest: 1000 };
  const receipt = { id: late.id.replace("01", "09"), on: TODAY, cents: 26_500, method: "PIX" };
  const settled = { ...NOTHING_SETTLED, lateFee: 500, interest: 1000 };
  const received = { ...late, receipts: [receipt], settled };
  const pair = (before: typeof late, after: typeof late): object => ({
    id: before.id,
    before,
    after,
  });
  const change = {
    id: late.id.replace("01", "08"),
    at: `${TODAY}T12:00:00.000Z`,
    text: "Recebimento",
    undone: false,
    enrollments: [],
    others: [],
    charges: [pair(late, received), pair(next, { ...next, own }), pair(last, { ...last, own })],
  };
  return studentLedger([received, { ...next, own }, { ...last, due: "2027-02-15", own }], {
    changes: [change] as unknown as ReturnType<typeof studentLedger>["changes"],
  });
}
void test("a receipt that was a mistake takes back what was agreed with it", async () => {
  const sent: SaveStudentLedgerInput[] = [];
  await openPage(agreedLedger, {
    onWrite: (path, input) => {
      if (path === "finance.saveStudentLedger") sent.push(input as SaveStudentLedgerInput);
      return { data: agreedLedger() };
    },
  });
  await openCharge(LATE);
  assert.match(text(), /Desfaz também a multa e os juros combinados com ele em 1 parcela/u);
  assert.match(text(), /A de 15\/02\/2027 mudou depois e fica com o que tem hoje/u);
  await choose("Foi lançado errado");
  await waitFor("the save", () => sent.length > 0);
  assert.deepEqual(
    sent[0]!.charges.put.map((row) => [row.due, row.receipts.length, row.own]),
    [
      ["2026-11-26", 0, {}],
      ["2027-01-11", 0, {}],
    ],
  );
  assert.match(sent[0]!.text, /Desfeito o combinado de multa e juros na próxima parcela/u);
});

void test("a correction says that what was agreed goes on", async () => {
  await openPage(agreedLedger);
  await openCharge(LATE);
  await choose("Corrigir");
  assert.match(text(), /combinados com este recebimento continuam em 2 parcelas/u);
});
