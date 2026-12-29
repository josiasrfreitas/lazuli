import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { SaveStudentLedgerInput } from "@lazuli/validators";
import { settle, waitFor } from "../support/trpc-dom.js";
import {
  closePage,
  fieldOf,
  fill,
  openCharge,
  openPage,
  panel,
  rowOf,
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
  // Waived fees are no one-off discount: no title is asked, and the list does not tell one.
  assert.doesNotMatch(text(), /Título do desconto/u);
  assert.doesNotMatch(said(rowOf(LATE)), /avulso/iu);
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

const LOWER = "O desconto desta parcela foi R$ 15,00";
const CREDIT = "Guardar R$ 10,00 como crédito";
const chosen = (): string[] =>
  [...panel().querySelectorAll("button[aria-pressed=true]")]
    .map((item) => said(item))
    .filter((item) => [LOWER, CREDIT].includes(item));

void test("on time, an amount that is neither the price nor the agreed one is asked about", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  assert.equal(submit().disabled, false);
  for (const [cents, ask] of [
    ["23500", true],
    ["22500", false],
    ["25000", false],
    ["22501", true],
  ] as const) {
    await fill(AMOUNT, cents);
    assert.equal(QUESTION.test(text()), ask, cents);
    assert.equal(submit().disabled, ask, cents);
  }
  await fill(AMOUNT, "23500");
  assert.match(text(), /Entraram R\$ 10,00 a mais que o combinado em dia \(R\$ 225,00\)\./u);
  assert.deepEqual(chosen(), []);
  assert.doesNotMatch(text(), /Outra cobrança/u);
  await choose(LOWER);
  assert.deepEqual(chosen(), [LOWER]);
  assert.match(text(), /A parcela fica paga\./u);
  assert.equal(submit().disabled, false);
  await choose(CREDIT);
  assert.deepEqual(chosen(), [CREDIT]);
  assert.equal(submit().disabled, false);
});

void test("a receipt already recorded with another discount is corrected without asking again", async () => {
  const known = paid(4, { due: "2026-10-26" });
  const receipts = known.receipts.map((row) => ({ ...row, cents: 23_500 }));
  const settled = { ...known.settled!, punctual: 1500 };
  await openPage(() => studentLedger([...OPEN, { ...known, receipts, settled }]));
  await openCharge("26/10/2026");
  await choose("Corrigir");
  assert.deepEqual(chosen(), [LOWER]);
  assert.equal(submit().disabled, false);
  await fill(AMOUNT, "24000");
  assert.deepEqual(chosen(), []);
  assert.equal(submit().disabled, true);
});

void test("a part paid late whose day is corrected is asked about, and settles nothing by itself", async () => {
  const known = paid(4, { due: "2026-10-26" });
  const receipts = known.receipts.map((row) => ({ ...row, on: "2026-11-10", cents: 23_500 }));
  const settled = { ...known.settled!, punctual: 0 };
  await openPage(() => studentLedger([...OPEN, { ...known, receipts, settled }]));
  await openCharge("26/10/2026");
  await choose("Corrigir");
  await fill("Dia em que entrou", "26/10/2026");
  assert.match(text(), QUESTION);
  assert.deepEqual(chosen(), []);
  assert.equal(submit().disabled, true);
});

const ODD = /Confira a vírgula/u;
/** R$ 170,00 on time out of R$ 250,00. */
const discounted = (): ReturnType<typeof studentLedger> => {
  // Nothing is late, or what is beyond the price would go there by itself.
  const ledger = studentLedger(OPEN.slice(1));
  return {
    ...ledger,
    charges: ledger.charges.map((charge) => ({
      ...charge,
      own: { ...charge.own, punctuality: 8000 },
    })),
  };
};

void test("on time, the notice of an odd amount waits for one far above the full price", async () => {
  await openPage(discounted);
  await openCharge("11/01/2027");
  for (const [cents, asks, odd] of [
    ["22001", true, false],
    ["23000", true, false],
    ["25000", false, false],
    ["33000", true, false],
    ["250000", true, true],
  ] as const) {
    await fill(AMOUNT, cents);
    assert.equal(submit().disabled, asks, cents);
    assert.equal(ODD.test(text()), odd, cents);
    assert.doesNotMatch(text(), /São R\$ 0,00/u);
  }
  await fill(AMOUNT, "23000");
  await choose("Guardar R$ 60,00 como crédito");
  assert.equal(submit().disabled, false);
  assert.doesNotMatch(text(), ODD);
  await choose("O desconto desta parcela foi R$ 20,00");
  assert.doesNotMatch(text(), ODD);
});
