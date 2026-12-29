import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { press, settle, waitFor } from "../support/trpc-dom.js";
import { closePage, fillIn, openCharge, openPage, said } from "../support/student-finance-page.js";
import { contractOf } from "../support/student-contract.js";
import { paid, studentLedger, tuition } from "../support/student-ledger.js";

afterEach(closePage);

const sheet = (): HTMLElement => document.querySelector<HTMLElement>("[role=dialog]")!;
const ready = (): Promise<void> =>
  waitFor("the contract", () => Boolean(sheet()?.querySelector("#mensalidade")));
function answers(): Record<string, object> {
  const { source, terms } = contractOf(studentLedger());
  return {
    "finance.contractRestructureSchedule": source,
    "finance.contractTerms": terms,
    "finance.previewContractRestructure": {
      version: "v1",
      changes: "Mensalidade: R$ 250,00 → R$ 300,00; Parcela 2: valor de R$ 250,00 para R$ 300,00",
      warnings: [],
      termsReach: null,
    },
  };
}

void test("Editar opens the sheet of a new enrollment with this contract, and reviews first", async () => {
  await openPage(() => studentLedger(), { answers: answers() });
  await settle(() => press("Editar contrato"));
  await ready();
  assert.match(said(sheet()), /Editar contrato/u);
  assert.doesNotMatch(said(sheet()), /Condições|Histórico|Teto|Desconto máximo|desistência/u);
  assert.equal(sheet().querySelectorAll("tbody tr").length, 3);
  const review = [...sheet().querySelectorAll("button")].find(
    (it) => said(it) === "Revisar mudanças",
  )!;
  assert.equal(review.disabled, true);
  await fillIn(sheet(), { label: "Mensalidade", value: "30000" });
  assert.match(said(sheet()), /Antes/iu);
  assert.equal(review.disabled, false);
  await settle(() => review.click());
  await waitFor("the review", () => said(sheet()).includes("Salvar mudanças"));
  assert.match(said(sheet()), /Parcela 2: valor de R\$ 250,00 para R\$ 300,00/u);
  await settle(() => press("Voltar"));
  assert.equal(sheet().querySelectorAll("tbody tr").length, 3);
});

void test("correcting instead of deleting opens the same sheet", async () => {
  await openPage(() => studentLedger(), { answers: answers() });
  await openCharge("11/01/2027");
  assert.ok(document.querySelector("aside"));
});

void test("the first digit of another number of installments takes none of them out", async () => {
  const total = studentLedger([
    paid(1, { due: "2026-12-10" }),
    ...[1, 2, 3, 4, 5].map((month) => tuition(month + 1, { due: `2027-0${month}-10` })),
  ]);
  const [enrollment] = total.enrollments;
  const ledger = { ...total, enrollments: [{ ...enrollment!, byTotal: true as const }] };
  const { source, terms } = contractOf(ledger, { pricedByTotal: true });
  await openPage(() => ledger, {
    answers: {
      ...answers(),
      "finance.contractRestructureSchedule": source,
      "finance.contractTerms": terms,
    },
  });
  await settle(() => press("Editar contrato"));
  await ready();
  for (const value of ["1", "12"]) await fillIn(sheet(), { label: "Parcelas", value });
  assert.equal(sheet().querySelectorAll("tbody tr").length, 12);
  assert.match(said(sheet()), /R\$ 1\.500,00/u);
  assert.doesNotMatch(said(sheet()), /R\$ 3\.000,00/u);
  // Back to the number there was, nothing has changed at all.
  await fillIn(sheet(), { label: "Parcelas", value: "6" });
  const review = [...sheet().querySelectorAll("button")].find(
    (it) => said(it) === "Revisar mudanças",
  )!;
  assert.equal(review.disabled, true);
});
