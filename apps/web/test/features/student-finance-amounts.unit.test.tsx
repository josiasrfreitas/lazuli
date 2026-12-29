import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { press, settle } from "../support/trpc-dom.js";
import { closePage, openPage, said } from "../support/student-finance-page.js";
import { paid, studentLedger, tuition } from "../support/student-ledger.js";

afterEach(closePage);

const AMOUNT = 3;
const headers = (): string[] =>
  [...document.querySelectorAll("thead th")].map((cell) => said(cell));
const amounts = (): string[][] =>
  [...document.querySelectorAll("tr[data-status]")].map((row) =>
    [...row.querySelectorAll("td")].slice(AMOUNT).map((cell) => said(cell)),
  );

/** On a screen as wide as this. */
function screenOf(width: number): void {
  const matches = (query: string): boolean => {
    const limit = /max-width: (\d+)px/u.exec(query);
    return limit !== null && width <= Number(limit[1]);
  };
  globalThis.matchMedia = ((query: string) => ({
    matches: matches(query),
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as object as typeof globalThis.matchMedia;
}
const saved = globalThis.matchMedia;
afterEach(() => {
  globalThis.matchMedia = saved;
});

const open = (): Promise<void> =>
  openPage(() =>
    studentLedger([
      tuition(1, { due: "2026-11-26" }),
      paid(2, { due: "2026-12-10" }),
      tuition(3, { due: "2027-01-11" }),
    ]),
  );
const BESIDE = [
  ["R$ 250,00+7,50Multa +5,00, Juros +2,50", "R$ 257,50 hoje", "Venceu há 30 dias"],
  ["R$ 250,00−25,00Desconto em dia −25,00", "R$ 225,00 em 10/12/2026", "Paga"],
  ["R$ 250,00−25,00Desconto em dia −25,00", "R$ 225,00 em dia", "A vencer"],
];

void test("each charge says what it comes to, and the closed panel makes room for the parts", async () => {
  screenOf(1280);
  await open();
  assert.deepEqual(headers().slice(AMOUNT), ["Valor", "A pagar / recebido", "Situação"]);
  assert.deepEqual(amounts(), BESIDE);
  await settle(() => press("Fechar"));
  assert.deepEqual(headers().slice(AMOUNT), [
    "Valor",
    "Desconto",
    "Multa",
    "Juros",
    "A pagar / recebido",
    "Situação",
  ]);
  assert.deepEqual(amounts(), [
    [
      "R$ 250,00",
      "",
      "+5,00Multa +5,00",
      "+2,50Juros +2,50",
      "R$ 257,50 hoje",
      "Venceu há 30 dias",
    ],
    ["R$ 250,00", "−25,00Desconto em dia −25,00em dia", "", "", "R$ 225,00 em 10/12/2026", "Paga"],
    ["R$ 250,00", "−25,00Desconto em dia −25,00em dia", "", "", "R$ 225,00 em dia", "A vencer"],
  ]);
});

void test("where the parts do not fit, they stay beside the price with the panel closed", async () => {
  screenOf(1100);
  await open();
  await settle(() => press("Fechar"));
  assert.deepEqual(amounts(), BESIDE);
});
