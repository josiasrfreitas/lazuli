import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { press, settle, waitFor, type Answer } from "../support/trpc-dom.js";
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
import { missingDay, readDate } from "../../src/features/students/finance/read-date.js";
import { chargeId, paid, studentLedger, tuition } from "../support/student-ledger.js";

const { cardTerms, paymentFacts, samePerson } =
  await import("../../src/features/students/finance/payment-facts.js");
const { parseReceipt } = await import("../../src/features/installments/payment/receipt-fields.js");
afterEach(closePage);

const idle = (): boolean => panel().querySelector("[aria-busy=true]") === null;
const CARD = { code: "CARD", name: "Cartão de crédito", credit: true };
const book = tuition(5, {
  due: "2027-01-11",
  kind: "MATERIAL",
  cents: 40_000,
  description: "Livro A",
});
const NO_CHOICE = { times: null, pct: null, bearer: "STUDENT" as const };

void test("the card says its times, and only books have a fee", () => {
  const cardFees = { "1": 5, "10": 10 };
  const parts = [{ charge: tuition(1, { due: "2027-01-11" }), cents: 25_000 }];
  assert.deepEqual(cardTerms(NO_CHOICE, { planned: undefined, cardFees, parts }), {
    times: 1,
    fee: null,
  });
  const both = [...parts, { charge: book, cents: 40_000 }];
  const { fee } = cardTerms(
    { ...NO_CHOICE, times: 10 },
    { planned: undefined, cardFees, parts: both },
  );
  assert.deepEqual(
    [fee?.source, fee?.booksCents, fee?.command?.pct, fee?.schoolCents],
    ["configured", 40_000, 10, 65_000],
  );
  assert.ok(fee!.chargedCents > 65_000);
  // Nobody configured three times, so nothing is made up.
  const none = cardTerms({ ...NO_CHOICE, times: 3 }, { planned: undefined, cardFees, parts: both });
  assert.deepEqual([none.fee?.source, none.fee?.command], ["missing", null]);
});

void test("what was agreed at the enrollment comes before the settings", () => {
  const planned = { method: null, installments: 10, feePct: 8, feeCents: 0 };
  const input = { planned, cardFees: { "10": 10 }, parts: [{ charge: book, cents: 40_000 }] };
  const terms = cardTerms(NO_CHOICE, input);
  assert.deepEqual([terms.times, terms.fee?.source, terms.fee?.command?.pct], [10, "agreed", 8]);
  assert.deepEqual(paymentFacts({ thirdParty: "  " }, terms), {
    card: { installments: 10, feePct: 8, bearer: "STUDENT" },
  });
  assert.equal(paymentFacts({ thirdParty: null }, null), null);
});

const read = (text: string): string | undefined => parseReceipt(text).payer;

void test("a proof tells who paid, and a shortened name is still the same person", () => {
  assert.equal(
    read("Valor: R$ 250,00\nPagador\nNome: Maria Inventada Souza"),
    "Maria Inventada Souza",
  );
  assert.equal(read("De: Maria Inventada Souza\nPara: Escola"), "Maria Inventada Souza");
  assert.equal(read("Origem: Maria Inventada\nPagador: José Inventado"), undefined);
  assert.equal(read("De: 12/01/2027 a 15/01/2027"), undefined);
  assert.ok(samePerson("Maria Inventada Souza", "MARIA I. SOUZA"));
  assert.ok(!samePerson("Maria Inventada Souza", "José Souza"));
});

function saving(books: StudentLedger): { sent: SaveStudentLedgerInput[]; answer: Answer } {
  const sent: SaveStudentLedgerInput[] = [];
  return {
    sent,
    answer: (_path, input) => {
      sent.push(input as SaveStudentLedgerInput);
      return { data: { ...books, version: "two" } };
    },
  };
}

void test("a Pix of someone else goes with the payment, and the common case sends nothing", async () => {
  const books = studentLedger();
  const { sent, answer } = saving(books);
  await openPage(() => books, { onWrite: answer });
  await openCharge("11/01/2027");
  await settle(() => press("Foi outra pessoa?"));
  await fill("Quem fez o Pix", "Maria Inventada");
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1 && idle());
  const [charge] = sent[0]!.charges.put;
  const [payment] = sent[0]!.payments!;
  assert.deepEqual(
    [payment?.thirdPartyName, payment?.receiptIds],
    ["Maria Inventada", [charge?.receipts[0]?.id]],
  );
  await openCharge("10/02/2027");
  await settle(() => submit().click());
  await waitFor("the second save", () => sent.length === 2);
  assert.equal(sent[1]!.payments, undefined);
});

void test("a book on the card asks for the fee nobody configured", async () => {
  const planned = {
    [chargeId(5)]: { method: "CARD" as never, installments: 10, feePct: 0, feeCents: 0 },
  };
  const first = studentLedger([book], { methods: [CARD] });
  const books = { ...first, cardFees: { "2": 5 }, details: { ...first.details, planned } };
  const { sent, answer } = saving(books);
  await openPage(() => books, { onWrite: answer });
  await openCharge("11/01/2027");
  assert.ok(fieldOf("No cartão"));
  assert.doesNotMatch(said(panel()), /Foi outra pessoa/u);
  await settle(() =>
    [...panel().querySelectorAll("button")].find((item) => said(item) === "Mudar")!.click(),
  );
  await fill("Taxa do cartão", "");
  assert.equal(submit().disabled, true);
  await fill("Taxa do cartão", "7,5");
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.deepEqual(sent[0]!.payments?.[0]?.card, {
    installments: 10,
    feePct: 7.5,
    bearer: "STUDENT",
  });
  assert.ok(rowOf("11/01/2027"));
});

void test("the times of a card are a whole number, refused as they were typed", async () => {
  const planned = {
    [chargeId(5)]: { method: "CARD" as never, installments: 13, feePct: 5, feeCents: 0 },
  };
  const first = studentLedger([book], { methods: [CARD] });
  const books = { ...first, details: { ...first.details, planned } };
  const { sent, answer } = saving(books);
  await openPage(() => books, { onWrite: answer });
  await openCharge("11/01/2027");
  await settle(() =>
    [...panel().querySelectorAll("button")].find((item) => said(item) === "Mudar")!.click(),
  );
  await fill("Taxa do cartão", "7,5");
  for (const times of ["1,2", "1.2", "0"]) {
    await fill("No cartão", times);
    assert.equal(fieldOf("No cartão").value, times);
    assert.match(said(panel()), /Use um número inteiro, de 1 a 99/u, times);
    await settle(() => submit().click());
    assert.equal(sent.length, 0);
  }
  await fill("No cartão", "14");
  assert.doesNotMatch(said(panel()), /Use um número inteiro/u);
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.equal(sent[0]!.payments?.[0]?.card?.installments, 14);
});

const signedOut: Answer = () => ({ refused: "Sessão expirada", code: "UNAUTHORIZED" });

void test("without a session nothing typed is lost, and the page says how to go on", async () => {
  await openPage(() => studentLedger(), { onWrite: signedOut });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "10000");
  await settle(() => submit().click());
  await waitFor("the warning", () => said(panel()).includes("Sua sessão expirou"));
  assert.match(fieldOf("Valor recebido").value, /100,00/u);
  assert.equal(submit().disabled, false);
});

void test("the next receipt of the same visit starts from the day and the method of the last", async () => {
  const books = studentLedger(undefined, {
    methods: [
      { code: "PIX", name: "Pix", credit: false },
      { code: "CASH", name: "Dinheiro", credit: false },
    ],
  });
  await openPage(() => books, { onWrite: saving(books).answer });
  await openCharge("11/01/2027");
  await fill("Dia em que entrou", "23/12/2026");
  await settle(() => submit().click());
  await waitFor("the save", () => said(submit()) === "Registrar R$ 225,00");
  await openCharge("10/02/2027");
  assert.equal(fieldOf("Dia em que entrou").value, "23/12/2026");
  assert.doesNotMatch(said(rowOf("10/02/2027")), /23\/12\/2026/u);
});

void test("a short date is of the year around today, and a missing day is said by name", () => {
  assert.equal(readDate("30/12", { near: "2027-01-05", past: true }), "2026-12-30");
  assert.equal(readDate("28/12", { near: "2026-12-27", past: true }), "2026-12-28");
  assert.equal(readDate("05/01", { near: "2026-12-27" }), "2026-01-05");
  assert.equal(missingDay("31/02/2027", "2026-12-27"), "Fevereiro não tem dia 31");
});

void test("a receipt registered with another student says where, one press away", async () => {
  const charge = paid(1, { due: "2026-11-26" });
  const ledger = studentLedger([charge]);
  ledger.details.payments[charge.receipts[0]!.id] = {
    id: chargeId(90),
    thirdPartyName: null,
    payerName: "Mãe Inventada",
    registeredBy: "Secretaria Inventada",
    registeredOn: "2026-11-25",
    cardFeeCents: 0,
    proofs: [],
    returned: [],
    shared: false,
    registeredIn: { studentId: chargeId(81), studentName: "Irmão Inventado" },
  };
  await openPage(() => ledger);
  await openCharge("26/11/2026");
  assert.match(said(panel()), /Registrado na página de Irmão Inventado/u);
  assert.match(said(panel()), /Pago por Mãe Inventada/u);
  assert.match(said(panel()), /Registrado por Secretaria Inventada em 25\/11\/2026/u);
  const link = [...panel().querySelectorAll("a")].find((item) => said(item) === "Irmão Inventado");
  assert.equal(link?.getAttribute("href"), `/alunos/${chargeId(81)}?secao=financeiro`);
});

void test("another title alone does not send the times of the card again", async () => {
  const { receipts, settled } = paid(1, { due: "2026-12-10" });
  const charge = {
    ...tuition(1, { due: "2026-12-10" }),
    receipts: receipts.map((row) => ({
      ...row,
      cents: 15_000,
      method: "CARD" as never,
      forgivenTitle: "Campanha",
    })),
    settled: { ...settled!, forgiven: 7500 },
  };
  const books = studentLedger([charge], { methods: [CARD] });
  const { sent, answer } = saving(books);
  await openPage(() => books, { onWrite: answer });
  await openCharge("10/12/2026");
  await settle(() => press("Corrigir"));
  assert.doesNotMatch(said(panel()), /No cartão/u);
  await fill("Título do desconto", "Irmãos");
  assert.doesNotMatch(said(panel()), /No cartão/u);
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.equal(sent[0]!.charges.put[0]?.receipts[0]?.forgivenTitle, "Irmãos");
  assert.equal(sent[0]!.payments, undefined);
});
