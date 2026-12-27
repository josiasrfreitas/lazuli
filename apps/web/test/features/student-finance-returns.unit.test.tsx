import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  accountOf,
  givenBack,
  readReceipt,
  receivableOn,
  withReceipt,
  type ReceiptAnswer,
} from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import { press, settle } from "../support/trpc-dom.js";
import {
  closePage,
  fieldOf,
  fill,
  openCharge,
  openPage,
  panel,
  rowOf,
  said,
} from "../support/student-finance-page.js";
import { OPEN, STUDENT, TODAY, chargeId, studentLedger } from "../support/student-ledger.js";

const { rememberVisit } = await import("../../src/features/students/finance/kept.js");
const YESTERDAY = "2026-12-25";
const DAY = "Dia em que entrou";
const AMOUNT = "Valor recebido";
afterEach(closePage);

function received(ledger: StudentLedger, index: number, on: string, part?: number): StudentLedger {
  const charge = ledger.charges.find(({ id }) => id === chargeId(index))!;
  const { expected } = receivableOn(accountOf(ledger, charge), on);
  const cents = part ?? expected.total;
  const reading = readReceipt({ expected, received: cents, typedFee: null, withoutFees: false });
  const answer: ReceiptAnswer | null = part ? "open" : (reading.answers[0] ?? null);
  return withReceipt(ledger, charge, {
    id: chargeId(70 + index),
    on,
    cents,
    method: "PIX",
    expected,
    reading,
    answer,
    agreeFrom: null,
    apart: { id: chargeId(80), description: "" },
  });
}
const text = (): string => said(panel());

void test("what the button would leave open is said beside it, with the fees in it", async () => {
  // With its history read from the server, as every charge has, or the terms alone price it.
  await openPage(() => received(studentLedger(), 1, TODAY));
  await openCharge("26/11/2026");
  assert.match(
    text(),
    /O dinheiro foi devolvido\s*Voltam a ficar em aberto R\$ 257,50, incluindo R\$ 7,50 de multa e juros/u,
  );
  assert.match(
    text(),
    /Foi lançado errado\s*Como se não tivesse entrado, com R\$ 257,50 em aberto/u,
  );
});

void test("a late charge given back counts its delay from the due date", async () => {
  await openPage(() => givenBack(received(studentLedger(), 1, TODAY), chargeId(1), { on: TODAY }));
  assert.match(said(rowOf("26/11/2026")), /Venceu há 30 dias/u);
  await openCharge("26/11/2026");
  assert.doesNotMatch(text(), /novo prazo/u);
});

void test("after money was given back it is received today, or for what is really open", async () => {
  const partly = received(studentLedger(), 3, YESTERDAY, 10_000);
  rememberVisit(STUDENT, { on: YESTERDAY, method: "PIX" });
  await openPage(() => givenBack(partly, chargeId(3), { on: TODAY }));
  await openCharge("10/02/2027");
  assert.equal(fieldOf(DAY).value, "26/12/2026");
  await fill(DAY, "25/12/2026");
  assert.match(said(fieldOf(AMOUNT).form), /Registrar R\$ 225,00/u);
  assert.match(text(), /A parcela fica paga/u);
  await fill(AMOUNT, "12500");
  assert.match(text(), /parcialmente paga, faltando R\$ 100,00/u);
});

void test("the notice of an unusual amount tells the surplus of the answer chosen", async () => {
  await openPage(() => studentLedger([OPEN[1]!, OPEN[2]!]));
  await openCharge("11/01/2027");
  await fill(AMOUNT, "30000");
  await settle(() => press("Abater da próxima"));
  assert.match(text(), /R\$ 50,00 acima de R\$ 250,00/u);
  assert.match(text(), /São R\$ 50,00 além de R\$ 250,00/u);
  assert.doesNotMatch(text(), /R\$ 75,00/u);
});
