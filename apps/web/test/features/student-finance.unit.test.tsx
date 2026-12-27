import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { ReactElement } from "react";
import type { StudentLedger } from "@lazuli/validators";
import type { Charge } from "@lazuli/domain/student-ledger";
import { mount, press, settle, type as write, waitFor, type Wire } from "../support/trpc-dom.js";
import {
  ENROLLMENT,
  OPEN,
  STUDENT,
  TODAY,
  chargeId,
  paid,
  studentLedger,
  tuition,
} from "../support/student-ledger.js";

// The list asks it before moving to the chosen line; the shared DOM has none.
Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });

const { trpc } = await import("../../src/lib/trpc.js");
const { StudentFinance } = await import("../../src/features/students/finance/student-finance.js");

let unmount: (() => Promise<void>) | undefined;
let refetch: () => void = () => {};
let calls: string[] = [];
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  calls = [];
});

/** Reads the page again, as it does when another screen changes the same money. */
function Reader(): ReactElement | null {
  const utils = trpc.useUtils();
  refetch = () => void utils.finance.studentLedger.invalidate();
  return null;
}
async function openPage(read: () => StudentLedger): Promise<void> {
  unmount = await mount(
    <>
      <Reader />
      <StudentFinance studentId={STUDENT} studentName="Aluna Inventada" />
    </>,
    (path) => {
      calls.push(path);
      return { data: path === "finance.studentLedger" ? (read() as Wire) : null };
    },
  );
  await waitFor("the list", () => rowOf("26/11/2026") !== undefined);
}
const rowOf = (due: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>("tbody tr")].find((row) =>
    // Lines of the list, not the enrollment above them.
    row.querySelectorAll("td")[2]?.textContent?.includes(due),
  );
const said = (node: Element | null | undefined): string =>
  (node?.textContent ?? "").replaceAll("\u00A0", " ");
const panel = (): HTMLElement => document.querySelector<HTMLElement>("aside form")!;
const submit = (): HTMLButtonElement =>
  panel().querySelector<HTMLButtonElement>("button[type=submit]")!;
const fieldOf = (label: string): HTMLInputElement => {
  const id = [...panel().querySelectorAll("label")]
    .find((item) => item.textContent === label)
    ?.getAttribute("for");
  const found = id ? document.getElementById(id) : null;
  assert.ok(found, `field ${label}`);
  return found as HTMLInputElement;
};
const fill = (label: string, value: string): Promise<void> =>
  settle(() => write(`[id="${fieldOf(label).id}"]`, value));
const check = (label: string): Promise<void> =>
  settle(() => {
    const line = [...panel().querySelectorAll("label")].find((item) => said(item).includes(label));
    assert.ok(line, `option ${label}`);
    line.querySelector<HTMLElement>("[role=checkbox]")!.click();
  });

async function openCharge(due: string, tab?: string): Promise<void> {
  await settle(() => rowOf(due)!.querySelector<HTMLElement>("td:nth-child(2) button")!.click());
  if (tab) await settle(() => press(tab));
}
const amount = (): string => said(submit()).trim();

void test("the suggested amount follows the day, with late fee and interest", async () => {
  await openPage(() => studentLedger());
  await openCharge("26/11/2026");
  assert.equal(amount(), "Registrar R$ 257,50");
  await fill("Dia em que entrou", "26/11/2026");
  assert.equal(amount(), "Registrar R$ 225,00");
});

void test("the surplus goes to another charge only after the person chooses it", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  await fill("Valor recebido", "45000");
  assert.equal(submit().disabled, true);
  await settle(() => press("Outra cobrança"));
  assert.doesNotMatch(said(rowOf("10/02/2027")), /Paga/u);
  await check("10/02/2027");
  assert.match(said(rowOf("11/01/2027")), /225,00 em 26\/12\/2026.*Paga/u);
  assert.match(said(rowOf("10/02/2027")), /225,00 em 26\/12\/2026.*Paga/u);
});

void test("credit takes its part off the amount, and can be all there is", async () => {
  await openPage(() => studentLedger([...OPEN, paid(4, "2026-10-26", { excess: 10_000 })]));
  await openCharge("11/01/2027");
  assert.equal(amount(), "Registrar R$ 225,00");
  await check("Usar R$ 100,00 de crédito");
  assert.equal(amount(), "Registrar R$ 125,00");
  await fill("Valor recebido", "");
  assert.equal(amount(), "Usar R$ 100,00 de crédito");
  assert.match(said(panel()), /parcialmente paga, faltando R\$ 125,00/u);
});

void test("nothing is written while the page only reads", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  assert.equal(submit().disabled, true);
  assert.match(said(panel()), /salvar ainda não funciona aqui/u);
  await settle(() => (panel() as HTMLFormElement).requestSubmit());
  assert.deepEqual([...new Set(calls)], ["finance.studentLedger"]);
  assert.doesNotMatch(said(rowOf("11/01/2027")), /Paga/u);
});

void test("a late answer updates the list and keeps what was typed", async () => {
  let ledger = studentLedger();
  await openPage(() => ledger);
  await openCharge("11/01/2027");
  await fill("Valor recebido", "12345");
  ledger = studentLedger([OPEN[0]!, OPEN[1]!, paid(3, "2027-02-10")], { version: "two" });
  await settle(refetch);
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
  await fill("Vencimento", "05/01/2027");
  assert.match(said(panel()), /Dei mais prazohoje R\$ 252,50A data estava erradahoje R\$ 225,00/u);
  assert.match(said(panel()), /Os R\$ 2,50 de juros até hoje continuam/u);
  await settle(() => press("A data estava errada"));
  assert.match(said(panel()), /encargos são refeitos/u);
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

const AGREED: Charge = tuition(1, "2027-01-05", {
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
  };
  const ledger = studentLedger([AGREED, tuition(5, "2026-11-26", { canceled: true })]);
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
