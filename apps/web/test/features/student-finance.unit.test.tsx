import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Charge } from "@lazuli/domain/student-ledger";
import { press, settle, waitFor } from "../support/trpc-dom.js";
import {
  calls,
  check,
  closePage,
  fieldOf,
  fill,
  openCharge,
  openPage,
  panel,
  refetch,
  rowOf,
  said,
  submit,
} from "../support/student-finance-page.js";
import { contractOf } from "../support/student-contract.js";
import {
  ENROLLMENT,
  OPEN,
  TODAY,
  chargeId,
  paid,
  studentLedger,
  tuition,
} from "../support/student-ledger.js";

afterEach(closePage);

const amount = (): string => said(submit()).trim();

void test("the suggested amount follows the day, with late fee and interest", async () => {
  await openPage(() => studentLedger());
  await openCharge("26/11/2026");
  assert.equal(amount(), "Registrar R$ 257,50");
  await fill("Dia em que entrou", "26/11/2026");
  assert.equal(amount(), "Registrar R$ 225,00");
});

void test("the surplus goes to a charge that is not late only after the person chooses it", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  await fill("Valor recebido", "45000");
  await check("26/11/2026");
  assert.equal(submit().disabled, true);
  assert.doesNotMatch(said(rowOf("10/02/2027")), /Paga/u);
  await check("10/02/2027");
  assert.match(said(rowOf("11/01/2027")), /225,00 em 26\/12\/2026.*Paga/u);
  assert.match(said(rowOf("10/02/2027")), /225,00 em 26\/12\/2026.*Paga/u);
});

void test("credit takes its part off the amount, and can be all there is", async () => {
  await openPage(() => studentLedger([...OPEN, paid(4, { due: "2026-10-26", excess: 10_000 })]));
  await openCharge("11/01/2027");
  assert.equal(amount(), "Registrar R$ 225,00");
  await check("Usar R$ 100,00 de crédito");
  assert.equal(amount(), "Registrar R$ 125,00");
  await fill("Valor recebido", "");
  assert.equal(amount(), "Usar R$ 100,00 de crédito");
  assert.match(said(panel()), /parcialmente paga, faltando R\$ 125,00/u);
});

void test("the terms of the enrollment are read here and changed in the contract, which saves", async () => {
  const { source, terms } = contractOf(studentLedger());
  await openPage(() => studentLedger(), {
    answers: { "finance.contractRestructureSchedule": source, "finance.contractTerms": terms },
  });
  assert.match(said(panel()), /Mensalidade/u);
  assert.equal(panel().querySelectorAll("input").length, 0);
  assert.doesNotMatch(said(document.body), /salvar ainda não funciona/u);
  await settle(() => press("Editar contrato"));
  await waitFor("the contract", () => calls.includes("finance.contractTerms"));
  assert.ok(document.querySelector("[role=dialog]"));
});

void test("a late answer updates the list and keeps what was typed", async () => {
  let ledger = studentLedger();
  await openPage(() => ledger);
  await openCharge("11/01/2027");
  await fill("Valor recebido", "12345");
  ledger = studentLedger([OPEN[0]!, OPEN[1]!, paid(3, { due: "2027-02-10" })], { version: "two" });
  await settle(() => refetch());
  await waitFor("the new answer", () => said(rowOf("10/02/2027")).includes("Paga"));
  assert.match(fieldOf("Valor recebido").value.replaceAll("\u00A0", " "), /123,45/u);
  assert.equal(amount(), "Registrar R$ 123,45");
});

void test("an overdue charge going ahead asks why, with what each answer leaves owed", async () => {
  await openPage(() => studentLedger());
  await openCharge("26/11/2026", "Mudar a cobrança");
  assert.doesNotMatch(said(panel()), /Por que mudou/u);
  await fill("Vencimento", "20/12/2026");
  assert.doesNotMatch(said(panel()), /Por que mudou/u);
  await fill("Novo vencimento", "05/01/2027");
  assert.match(said(panel()), /Dei mais prazohoje R\$ 252,50A data estava erradahoje R\$ 225,00/u);
  assert.match(said(panel()), /Os R\$ 2,50 de juros até hoje continuam/u);
  await settle(() => press("A data estava errada"));
  assert.match(said(panel()), /como se a data sempre tivesse sido esta/u);
  // The answer never reaches other installments by itself.
  assert.match(said(panel()), /1 parcela é adiada/u);
});

void test("the reason is asked only where it is required", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027", "Mudar a cobrança");
  assert.doesNotMatch(said(panel()), /Motivo/u);
  await fill("Valor", "20000");
  assert.match(said(panel()), /Motivo/u);
  await fill("Valor", "25000");
  assert.doesNotMatch(said(panel()), /Motivo/u);
  await settle(() => press("Não cobrar"));
  assert.match(said(panel()), /Motivo/u);
  assert.match(said(rowOf("11/01/2027")), /Cancelada/u);
  await settle(() => press("Voltar"));
  assert.doesNotMatch(said(rowOf("11/01/2027")), /Cancelada/u);
});

const AGREED: Charge = tuition(1, {
  due: "2027-01-05",
  extended: { on: TODAY, owed: 250, from: "2027-01-05" },
});
void test("an agreement in force is told, locks the date and can be undone", async () => {
  const agreement = {
    id: chargeId(90),
    chargeId: chargeId(1),
    on: TODAY,
    previousDue: "2026-11-26",
    newDue: "2027-01-05",
    reductionCents: 0,
    reason: "Combinado por telefone",
    actorName: "Secretaria",
    undone: false,
    at: `${TODAY}T12:00:00.000Z`,
    negotiation: null,
  };
  const ledger = studentLedger([AGREED, tuition(5, { due: "2026-11-26", canceled: true })]);
  ledger.details.agreements = [agreement];
  assert.equal(ledger.enrollments[0]?.id, ENROLLMENT);
  await openPage(() => ledger);
  await openCharge("05/01/2027", "Mudar a cobrança");
  assert.match(said(panel()), /Acordo de 26\/12\/2026: vence em 05\/01\/2027, com R\$ 2,50/u);
  assert.equal(fieldOf("Vencimento").disabled, true);
  await settle(() => press("Desfazer o acordo"));
  assert.match(said(panel()), /O vencimento volta para 26\/11\/2026/u);
  assert.equal(rowOf("05/01/2027"), undefined);
});

void test("a tuition paid in part is not counted as paid", async () => {
  const part = tuition(1, {
    due: "2026-12-30",
    receipts: [{ id: chargeId(60), on: TODAY, cents: 5000, method: "PIX" }],
  });
  await openPage(() => studentLedger([part, tuition(2, { due: "2027-01-11" })]));
  assert.match(said(rowOf("30/12/2026")), /Parcial/u);
  assert.match(said(document.querySelector("tbody")), /0 de 2 pagas/u);
});

void test("one press moves this and the next ones a month, or only this one", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027", "Mudar a cobrança");
  const press1 = (label: string): Promise<void> =>
    settle(() => panel().querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click());
  await press1("Um mês depois");
  assert.equal(fieldOf("Novo vencimento").value, "11/02/2027");
  assert.match(said(panel()), /Matrícula 2026\.2Vencimento original: 11\/01\/2027/u);
  assert.match(said(panel()), /1 mês depois/u);
  assert.ok(rowOf("11/02/2027"));
  assert.ok(rowOf("10/03/2027"));
  await settle(() => press("Só esta"));
  assert.ok(rowOf("10/02/2027"));
  assert.equal(rowOf("10/03/2027"), undefined);
  await press1("Um mês antes");
  assert.ok(rowOf("11/01/2027"));
  // The day somebody wrote is the day of the months that follow.
  await fill("Vencimento", "31/01/2027");
  await press1("Um mês depois");
  assert.equal(fieldOf("Novo vencimento").value, "28/02/2027");
  await press1("Um mês depois");
  assert.equal(fieldOf("Novo vencimento").value, "31/03/2027");
});

void test("the note of a fee says it may show in the receivables", async () => {
  await openPage(() =>
    studentLedger([tuition(2, { due: "2027-01-11", kind: "ENROLLMENT_FEE", enrollmentId: null })]),
  );
  await openCharge("11/01/2027", "Mudar a cobrança");
  await settle(() => press("Adicionar observação"));
  assert.match(said(panel()), /pode aparecer em Recebíveis/u);
  assert.doesNotMatch(said(panel()), /Só aparece nesta página/u);
});

void test("tuition has a note, a loose charge has a name, and only what can change offers it", async () => {
  await openPage(() =>
    studentLedger([
      tuition(2, { due: "2027-01-11" }),
      tuition(3, { due: "2027-02-10", kind: "OTHER", description: "Camiseta", enrollmentId: null }),
    ]),
  );
  await openCharge("11/01/2027", "Mudar a cobrança");
  assert.match(said(panel()), /Mensalidade · Matrícula 2026\.2Vencimento: 11\/01\/2027/u);
  assert.doesNotMatch(said(panel()), /Trocar/u);
  await settle(() => press("Adicionar observação"));
  assert.match(said(panel()), /Só aparece nesta página/u);
  await fill("Observação", "Pago pela avó");
  assert.match(said(rowOf("11/01/2027")), /Pago pela avó/u);
  await openCharge("10/02/2027", "Mudar a cobrança");
  assert.equal(fieldOf("Nome").value, "Camiseta");
  await settle(() => press("Trocar o tipo ou a matrícula"));
  assert.match(said(panel()), /Taxa de matrícula/u);
  assert.throws(() => fieldOf("Observação"), /field Observação/u);
});

void test("what is still owed names only the fees there are", async () => {
  const { feesWords } = await import("../../src/features/students/finance/texts.js");
  assert.equal(feesWords({ lateFee: 500, interest: 0 }), "multa");
  assert.equal(feesWords({ lateFee: 0, interest: 250 }), "juros até hoje");
  assert.equal(feesWords({ lateFee: 500, interest: 250 }), "multa e juros até hoje");
});
