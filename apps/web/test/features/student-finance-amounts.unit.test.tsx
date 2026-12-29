import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { press, settle } from "../support/trpc-dom.js";
import { closePage, openPage, said } from "../support/student-finance-page.js";
import { NOTHING_SETTLED } from "@lazuli/domain/student-ledger";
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

const IMPORTED = {
  ...paid(4, { due: "2026-10-10" }),
  receipts: paid(4, { due: "2026-10-10" }).receipts.map((row) => ({ ...row, cents: 21_000 })),
  settled: { ...NOTHING_SETTLED, forgiven: 4000 },
};
const open = (): Promise<void> =>
  openPage(() =>
    studentLedger([
      IMPORTED,
      tuition(1, { due: "2026-11-26" }),
      paid(2, { due: "2026-12-10" }),
      tuition(3, { due: "2027-01-11" }),
    ]),
  );
const HEADERS = ["Valor", "Diferença", "A pagar / recebido", "Situação"];
const LINES = [
  ["R$ 250,00", "−40,00 avulsoDesconto avulso −40,00", "R$ 210,00 em 10/10/2026", "Paga"],
  [
    "R$ 250,00",
    "+7,50 multa + jurosMulta +5,00, Juros +2,50",
    "R$ 257,50 hoje",
    "Venceu há 30 dias",
  ],
  ["R$ 250,00", "−25,00 em diaDesconto em dia −25,00", "R$ 225,00 em 10/12/2026", "Paga"],
  ["R$ 250,00", "−25,00 em diaDesconto em dia −25,00", "R$ 225,00 em dia", "A vencer"],
];

void test("one column says how far from the price each charge ended, and why", async () => {
  screenOf(1280);
  await open();
  assert.deepEqual(headers().slice(AMOUNT), HEADERS);
  assert.deepEqual(amounts(), LINES);
  await settle(() => press("Fechar"));
  assert.deepEqual(headers().slice(AMOUNT), HEADERS);
  // Written out: nothing is left for the pointer to open.
  assert.deepEqual(
    amounts().map(([, difference]) => difference),
    [
      "−40,00 desconto avulsoDesconto avulso −40,00",
      "+5,00 multa+2,50 jurosMulta +5,00, Juros +2,50",
      "−25,00 desconto em diaDesconto em dia −25,00",
      "−25,00 desconto em diaDesconto em dia −25,00",
    ],
  );
});

void test("where there is little room, the closed panel changes nothing in the list", async () => {
  screenOf(1100);
  await open();
  await settle(() => press("Fechar"));
  assert.deepEqual(amounts(), LINES);
});

void test("the closed panel leaves room for the reason of a discount", async () => {
  screenOf(1280);
  const before = { ...tuition(1, { due: "2027-01-10" }), extended: null };
  const after = { ...before, own: { discount: 3000 } };
  await openPage(() =>
    studentLedger([after], {
      changes: [
        {
          id: "00000000-0000-4000-8000-0000000000c2",
          at: "2026-12-20T12:00:00.000Z",
          text: "Mensalidade de 10/01/2027 mudou. Motivo: Indicação de aluno",
          undone: false,
          newPayer: null,
          enrollments: [],
          charges: [{ id: before.id, before, after }],
          others: [],
        },
      ],
    }),
  );
  assert.doesNotMatch(amounts()[0]![1]!, /Indicação/u);
  await settle(() => press("Fechar"));
  assert.match(amounts()[0]![1]!, /Indicação de aluno$/u);
});

void test("a late charge with a one-off discount tells both, and they add up to what it owes", async () => {
  await openPage(() => studentLedger([tuition(1, { due: "2026-11-26", own: { discount: 6000 } })]));
  const [line] = amounts();
  assert.match(line![1]!, /^−\d+,\d\d fixo \+ multa \+ juros/u);
  const cents = (text: string): number =>
    Number(/(−?)\+?(\d+),(\d\d)/u.exec(text)!.slice(1).join("").replace("−", "-"));
  assert.equal(cents(line![0]!) + cents(line![1]!), cents(line![2]!));
});

void test("what the end of an enrollment let go is not called a discount", async () => {
  const base = studentLedger([IMPORTED]);
  const enrollments = base.enrollments.map((row) => ({ ...row, endedOn: "2026-12-01" }));
  await openPage(() => ({ ...base, enrollments }));
  const [line] = amounts();
  assert.match(line![1]!, /^−40,00 dispensado/u);
  assert.equal(line![3], "Parcialmente paga");
});
