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
  said,
  submit,
} from "../support/student-finance-page.js";
import { OPEN, chargeId, paid, studentLedger } from "../support/student-ledger.js";

afterEach(closePage);

const ALL = "O dinheiro foi devolvido";
const PART = "Devolver só uma parte";
const MISTAKE = "Foi lançado errado";
const text = (): string => said(panel());
const buttons = (): string[] => [...panel().querySelectorAll("button")].map((item) => said(item));
const foot = (): string => said(panel().querySelector("footer"));
const chosen = (): string[] =>
  [...panel().querySelectorAll("[data-way][aria-pressed=true]")].map((item) => said(item));
const escape = (): Promise<void> =>
  settle(() => {
    document.activeElement!.dispatchEvent(
      new globalThis.window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
const PAID = (): StudentLedger =>
  studentLedger([OPEN[0]!, paid(2, { due: "2027-01-11" }), OPEN[2]!]);

/** Opens the paid charge; previews are answered with it as sent, and saves by `onSave`. */
async function openPaid(
  onSave: Answer = () => ({ data: PAID() }),
  ledger = PAID(),
): Promise<SaveStudentLedgerInput[]> {
  const saved: SaveStudentLedgerInput[] = [];
  await openPage(() => ledger, {
    onWrite: (path, input) => {
      const sent = input as SaveStudentLedgerInput;
      if (path.includes("preview")) {
        const put = new Map(sent.charges.put.map((row) => [row.id, row]));
        return {
          data: { ...ledger, charges: ledger.charges.map((row) => put.get(row.id) ?? row) },
        };
      }
      saved.push(sent);
      return onSave(path, input);
    },
  });
  await openCharge("11/01/2027");
  return saved;
}

void test("a way chosen opens its box in the same panel, and the footer confirms it", async () => {
  await openPaid();
  assert.doesNotMatch(text(), /Dizer o motivo|Motivo/u);
  assert.match(foot(), /Ver mensalidade de/u);
  await settle(() => press(ALL));
  assert.deepEqual(chosen(), [ALL]);
  assert.equal(document.activeElement, fieldOf("Motivo (opcional)"));
  assert.doesNotMatch(foot(), /Ver mensalidade de/u);
  assert.match(foot(), /Devolver R\$ 225,00 e deixar em aberto.*Volta a dever/u);
  assert.ok(buttons().includes("Confirmar"));
  // The three ways go on in sight.
  for (const name of [ALL, PART, MISTAKE]) assert.ok(buttons().includes(name));
  await settle(() => press(ALL));
  assert.deepEqual(chosen(), []);
  assert.doesNotMatch(text(), /Motivo|Confirmar/u);
  assert.match(foot(), /Ver mensalidade de/u);
});

void test("changing the way changes the questions and keeps the reason", async () => {
  await openPaid();
  await settle(() => press(ALL));
  await fill("Motivo (opcional)", "Mudou de cidade");
  await settle(() => press(PART));
  assert.deepEqual(chosen(), [PART]);
  assert.equal(document.activeElement, fieldOf("Valor devolvido"));
  assert.equal(fieldOf("Motivo (opcional)").value, "Mudou de cidade");
  assert.doesNotMatch(text(), /deixar em aberto/u);
  await fill("Valor devolvido", "3000");
  await waitFor("the result", () => /devolução de R\$ 30,00/u.test(foot()));
  // Closed and open again, in the box the person was in.
  await settle(() => press("Fechar"));
  await openCharge("11/01/2027");
  assert.deepEqual(chosen(), [PART]);
  assert.match(fieldOf("Valor devolvido").value, /30,00/u);
  assert.equal(fieldOf("Motivo (opcional)").value, "Mudou de cidade");
  await settle(() => press(ALL));
  assert.equal(fieldOf("Motivo (opcional)").value, "Mudou de cidade");
});

void test("it opens again in the way last chosen, also when only the part was typed", async () => {
  await openPaid();
  await settle(() => press(PART));
  await fill("Valor devolvido", "3000");
  await settle(() => press(ALL));
  await settle(() => press("Fechar"));
  await openCharge("11/01/2027");
  assert.deepEqual(chosen(), [ALL]);
  await settle(() => press(PART));
  assert.match(fieldOf("Valor devolvido").value, /30,00/u);
  await settle(() => press("Fechar"));
  await openCharge("11/01/2027");
  assert.deepEqual(chosen(), [PART]);
});

void test("Escape closes the box first, and only then the panel", async () => {
  await openPaid();
  await settle(() => press(ALL));
  await escape();
  assert.deepEqual(chosen(), []);
  assert.match(foot(), /Ver mensalidade de/u);
  assert.equal(said(document.activeElement), ALL);
  await escape();
  assert.doesNotMatch(said(document.body), /Retirar recebimento/u);
});

void test("part of the money goes back with its reason, in one save", async () => {
  const saved = await openPaid();
  await settle(() => press(PART));
  assert.equal(submit().disabled, true);
  assert.match(foot(), /Falta o valor devolvido/u);
  await fill("Valor devolvido", "99900");
  assert.match(foot(), /O valor é maior que o recebimento/u);
  assert.equal(submit().disabled, true);
  await fill("Valor devolvido", "3000");
  await fill("Motivo (opcional)", "Aula cancelada");
  await waitFor("the result", () => !submit().disabled);
  await settle(() => press("Confirmar"));
  await waitFor("the save", () => saved.length === 1);
  assert.deepEqual(
    saved[0]!.refunds?.map(({ cents, reason }) => [cents, reason]),
    [[3000, "Aula cancelada"]],
  );
  assert.match(saved[0]!.text, /Motivo: Aula cancelada/u);
});

for (const { way, act } of [
  { way: ALL, act: () => settle(() => press("Confirmar")) },
  { way: MISTAKE, act: () => settle(() => press(MISTAKE)) },
])
  void test(`what could not be saved is said, and nothing typed is lost: ${way}`, async () => {
    const saved = await openPaid(() => ({ refused: "Não deu para salvar agora." }));
    await settle(() => press(ALL));
    await fill("Motivo (opcional)", "Mudou de cidade");
    await act();
    await waitFor("the reason", () => foot().includes("Não deu para salvar agora."));
    assert.equal(saved.length, 1);
    if (way === MISTAKE) {
      assert.deepEqual(chosen(), []);
      await settle(() => press(ALL));
    }
    assert.deepEqual(chosen(), [ALL]);
    assert.equal(fieldOf("Motivo (opcional)").value, "Mudou de cidade");
  });

void test("with two receipts the last goes back whole, and the part asks which one", async () => {
  const ledger = PAID();
  const charge = ledger.charges.find(({ id }) => id === chargeId(2))!;
  const [first] = charge.receipts;
  const two = [
    { ...first!, cents: 10_000 },
    { ...first!, id: chargeId(77), cents: 12_500 },
  ];
  const saved = await openPaid(undefined, {
    ...ledger,
    charges: ledger.charges.map((row) => (row === charge ? { ...row, receipts: two } : row)),
  });
  assert.match(text(), /Retirar o último/u);
  await settle(() => press(PART));
  assert.match(text(), /De qual recebimento/u);
  await settle(() => press(ALL));
  assert.match(foot(), /Devolver R\$ 125,00/u);
  await settle(() => press("Confirmar"));
  await waitFor("the save", () => saved.length === 1);
  assert.deepEqual(
    saved[0]!.refunds?.map(({ receiptId, cents }) => [receiptId, cents]),
    [[chargeId(77), 12_500]],
  );
});

/** One more receipt, all of it given back later: the first one can only be redone by the server. */
function heldLedger(): StudentLedger {
  const charge = paid(2, { due: "2027-01-11" });
  const [first] = charge.receipts;
  const receipts = [first!, { ...first!, id: chargeId(77), cents: 0 }];
  return studentLedger([OPEN[0]!, { ...charge, receipts }, OPEN[2]!]);
}

void test("a mistake with something after it shows the result in a box before it goes", async () => {
  const saved = await openPaid(undefined, heldLedger());
  assert.doesNotMatch(text(), /Houve outra mudança/u);
  await settle(() => press(ALL));
  await fill("Motivo (opcional)", "Mudou de cidade");
  await settle(() => press(MISTAKE));
  assert.deepEqual(chosen(), [MISTAKE]);
  assert.match(text(), /Houve outra mudança nesta cobrança depois deste recebimento/u);
  assert.doesNotMatch(text(), /Motivo/u);
  for (const name of [ALL, PART, MISTAKE]) assert.ok(buttons().includes(name));
  await waitFor("the result", () => !submit().disabled);
  assert.match(foot(), /Retirar o recebimento de R\$ 225,00.*Ficam faltando R\$/u);
  assert.equal(saved.length, 0);
  // Pressed again it only closes, and what was typed for the other way is still there.
  await settle(() => press(MISTAKE));
  assert.deepEqual(chosen(), []);
  assert.equal(saved.length, 0);
  await settle(() => press(ALL));
  assert.equal(fieldOf("Motivo (opcional)").value, "Mudou de cidade");
  await settle(() => press(MISTAKE));
  await escape();
  assert.deepEqual(chosen(), []);
  await settle(() => press(MISTAKE));
  await waitFor("the result again", () => !submit().disabled);
  await settle(() => press("Confirmar"));
  await waitFor("the save", () => saved.length === 1);
  const row = saved[0]!.charges.put.find(({ id }) => id === chargeId(2))!;
  assert.deepEqual(
    row.receipts.map(({ id }) => id),
    [chargeId(77)],
  );
  assert.doesNotMatch(saved[0]!.text, /Motivo/u);
});
