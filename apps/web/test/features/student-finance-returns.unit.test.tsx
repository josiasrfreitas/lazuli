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
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { press, settle, waitFor } from "../support/trpc-dom.js";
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
import { OPEN, STUDENT, TODAY, chargeId, paid, studentLedger } from "../support/student-ledger.js";

const { rememberVisit } = await import("../../src/features/students/finance/kept.js");
const YESTERDAY = "2026-12-25";
const DAY = "Dia em que entrou";
const AMOUNT = "Valor recebido";
afterEach(closePage);

type Received = { index: number; on: string; part?: number };
function received(ledger: StudentLedger, { index, on, part }: Received): StudentLedger {
  const charge = ledger.charges.find(({ id }) => id === chargeId(index))!;
  const { expected } = receivableOn(accountOf(ledger, charge), on);
  const cents = part ?? expected.total;
  const reading = readReceipt({ expected, received: cents, typedFee: null, withoutFees: false });
  const answer: ReceiptAnswer | null = part ? "open" : (reading.answers[0] ?? null);
  return withReceipt(ledger, {
    charge,
    id: chargeId(70 + index + charge.receipts.length * 10),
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
  await openPage(() => received(studentLedger(), { index: 1, on: TODAY }));
  await openCharge("26/11/2026");
  assert.match(text(), /Lançado errado: Como se não tivesse entrado, com R\$ 257,50 em aberto/u);
  await settle(() => press("O dinheiro foi devolvido"));
  assert.match(text(), /Volta a dever R\$ 257,50, incluindo R\$ 7,50 de multa e juros/u);
  await settle(() => press("Cancelar"));
  assert.match(text(), /Não se deve mais nada dela, nem multa e juros/u);
  await settle(() => press("Mudar o vencimento"));
  assert.match(text(), /Escolha a data nova/u);
  await settle(() => press("Um mês depois"));
});

void test("a late charge given back counts its delay from the due date", async () => {
  await openPage(() =>
    givenBack(received(studentLedger(), { index: 1, on: TODAY }), {
      chargeId: chargeId(1),
      on: TODAY,
    }),
  );
  assert.match(said(rowOf("26/11/2026")), /Venceu há 30 dias/u);
  await openCharge("26/11/2026");
  assert.doesNotMatch(text(), /novo prazo/u);
});

void test("after money was given back it is received today, or for what is really open", async () => {
  const partly = received(studentLedger(), { index: 3, on: YESTERDAY, part: 10_000 });
  rememberVisit(STUDENT, { on: YESTERDAY, method: "PIX" });
  await openPage(() => givenBack(partly, { chargeId: chargeId(3), on: TODAY }));
  await openCharge("10/02/2027");
  assert.equal(fieldOf(DAY).value, "26/12/2026");
  await fill(DAY, "25/12/2026");
  assert.match(said(fieldOf(AMOUNT).form), /Registrar R\$ 225,00/u);
  assert.match(text(), /A parcela fica paga/u);
  // The whole sum, with what came in before at its own amount and what went back beside it.
  assert.match(
    text(),
    /Combinado\s*R\$ 250,00\s*Desconto em dia\s*− R\$ 25,00\s*25\/12\/2026, Pix.*R\$ 100,00/u,
  );
  await fill(AMOUNT, "12500");
  assert.match(text(), /parcialmente paga, faltando R\$ 100,00/u);
});

void test("the statement keeps the amount of each Pix, with what went back beside it", async () => {
  const partly = received(studentLedger(), { index: 3, on: YESTERDAY, part: 10_000 });
  await openPage(() =>
    received(givenBack(partly, { chargeId: chargeId(3), on: TODAY }), {
      index: 3,
      on: TODAY,
      part: 12_500,
    }),
  );
  await openCharge("10/02/2027");
  assert.match(
    text(),
    /25\/12\/2026, Pix\s*− R\$ 100,00\s*Devolvido em 26\/12\/2026\s*\+ R\$ 100,00\s*26\/12\/2026, Pix\s*− R\$ 125,00\s*Corrigir\s*Em aberto hoje\s*R\$ 100,00/u,
  );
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

void test("a refund left half filled waits for its own charge, and for no other", async () => {
  await openPage(() =>
    studentLedger([paid(1, { due: "2026-11-26" }), paid(2, { due: "2027-01-11" }), OPEN[2]!]),
  );
  const refund = async (due: string): Promise<void> => {
    await openCharge(due);
    // Left open with something typed, it is open again by itself.
    if (!text().includes("Motivo")) await settle(() => press("O dinheiro foi devolvido"));
  };
  await refund("11/01/2027");
  await fill("Motivo", "Mudou de cidade");
  await settle(() => press("Mudar o vencimento"));
  await settle(() => press("Um mês depois"));
  await settle(() => press("O dinheiro foi devolvido"));
  assert.doesNotMatch(text(), /Motivo/u);
  await settle(() => press("O dinheiro foi devolvido"));
  assert.equal(fieldOf("Motivo").value, "Mudou de cidade");
  assert.equal(fieldOf("Novo vencimento").value, "11/02/2027");
  await refund("26/11/2026");
  assert.equal(fieldOf("Motivo").value, "");
  assert.doesNotMatch(text(), /Ficou guardado|11\/02\/2027/u);
  await settle(() => press("Fechar"));
  await refund("11/01/2027");
  assert.match(text(), /Ficou guardado/u);
  assert.equal(fieldOf("Motivo").value, "Mudou de cidade");
  assert.equal(fieldOf("Novo vencimento").value, "11/02/2027");
  await settle(() => press("Descartar"));
  assert.equal(fieldOf("Motivo").value, "");
  await settle(() => press("Fechar"));
  await refund("11/01/2027");
  assert.doesNotMatch(text(), /Ficou guardado/u);
});

/** Whether the browser asks before the page is loaded again. */
const asks = (): boolean =>
  !globalThis.window.dispatchEvent(
    new globalThis.window.Event("beforeunload", { cancelable: true }),
  );
for (const { name, open, type } of [
  {
    name: "a refund",
    open: async () => {
      await openCharge("11/01/2027");
      await settle(() => press("O dinheiro foi devolvido"));
    },
    type: () => fill("Motivo", "Mudou de cidade"),
  },
  {
    name: "a change",
    open: () => openCharge("10/02/2027", "Mudar a cobrança"),
    type: () => fill("Valor", "R$ 275,00"),
  },
  {
    name: "a new charge",
    open: async () => {
      await settle(() => press("Lançar cobrança"));
      await waitFor("the panel", () => said(panel()).includes("Em quantas vezes"));
    },
    type: async () => {
      await settle(() =>
        [...panel().querySelectorAll("button")].find((item) => said(item) === "Outra")!.click(),
      );
      await fill("Descrição", "Passeio");
    },
  },
])
  void test(`loading the page again asks first with ${name} half typed, open or closed`, async () => {
    await openPage(() => studentLedger([paid(2, { due: "2027-01-11" }), OPEN[2]!]));
    await open();
    assert.equal(asks(), false);
    await type();
    assert.equal(asks(), true);
    await settle(() => press("Fechar"));
    assert.equal(asks(), true);
    await open();
    await settle(() => press("Descartar"));
    assert.equal(asks(), false);
  });

void test("with the last receipt all given back, the panel takes back the one before it", async () => {
  const both = received(received(studentLedger(), { index: 3, on: YESTERDAY, part: 10_000 }), {
    index: 3,
    on: YESTERDAY,
    part: 5000,
  });
  const now = givenBack(both, { chargeId: chargeId(3), on: TODAY });
  const [first, last] = now.charges.find(({ id }) => id === chargeId(3))!.receipts;
  assert.deepEqual([first!.cents, last!.cents], [10_000, 0]);
  const asked: SaveStudentLedgerInput[] = [];
  await openPage(() => now, {
    onWrite: (_path, input) => {
      asked.push(input as SaveStudentLedgerInput);
      return { data: now };
    },
  });
  await openCharge("10/02/2027");
  await settle(() => press("O dinheiro foi devolvido"));
  await waitFor("what the server says", () => asked.length > 0);
  const { refunds, charges } = asked.at(-1)!;
  assert.deepEqual(
    refunds?.map(({ receiptId, cents }) => [receiptId, cents]),
    [[first!.id, 10_000]],
  );
  assert.deepEqual(
    charges.put[0]!.receipts.map(({ cents }) => cents),
    [0, 0],
  );
});

void test("money that also paid another charge says what that one owes again", async () => {
  const ledger = studentLedger();
  const charge = ledger.charges.find(({ id }) => id === chargeId(2))!;
  const { expected } = receivableOn(accountOf(ledger, charge), TODAY);
  // Only what is above the agreed amount goes to the next one.
  const cents = expected.base + 3000;
  const paid = withReceipt(ledger, {
    charge,
    id: chargeId(72),
    on: TODAY,
    cents,
    method: "PIX",
    expected,
    reading: readReceipt({ expected, received: cents, typedFee: null, withoutFees: false }),
    answer: "next",
    agreeFrom: null,
    apart: { id: chargeId(80), description: "" },
  });
  await openPage(() => paid);
  await openCharge("11/01/2027");
  await settle(() => press("O dinheiro foi devolvido"));
  assert.match(text(), /de 10\/02\/2027 volta a dever R\$ 30,00/u);
  assert.equal(fieldOf("Motivo").placeholder, "");
});

void test("a next one already paid with that credit owes again only what the credit was worth", async () => {
  const ledger = studentLedger();
  const charge = ledger.charges.find(({ id }) => id === chargeId(2))!;
  const { expected } = receivableOn(accountOf(ledger, charge), TODAY);
  const cents = expected.base + 3000;
  const over = withReceipt(ledger, {
    charge,
    id: chargeId(72),
    on: TODAY,
    cents,
    method: "PIX",
    expected,
    reading: readReceipt({ expected, received: cents, typedFee: null, withoutFees: false }),
    answer: "next",
    agreeFrom: null,
    apart: { id: chargeId(80), description: "" },
  });
  await openPage(() => received(over, { index: 3, on: TODAY }));
  await openCharge("11/01/2027");
  await settle(() => press("O dinheiro foi devolvido"));
  assert.match(text(), /de 10\/02\/2027 volta a dever R\$ 30,00/u);
});

/** The other screen did the same first, so this one is refused over what it reads next. */
async function late(
  first: StudentLedger,
  { after, act }: { after: StudentLedger; act: () => Promise<void> },
): Promise<string> {
  let now = first;
  await openPage(() => now, {
    onWrite: () => {
      now = { ...after, version: "two" };
      return { refused: "Confira como ficou e salve de novo.", code: "CONFLICT" };
    },
  });
  await openCharge("11/01/2027");
  await act();
  await waitFor("the answer", () => text().includes("em outra tela"));
  assert.doesNotMatch(text(), /salve de novo|Registrar/u);
  assert.equal(text().split("em outra tela").length, 2, "said once");
  return text();
}

void test("what was already done on another screen is said, without offering the opposite", async () => {
  const open = studentLedger();
  const paid = received(open, { index: 2, on: TODAY });
  const back = givenBack(paid, { chargeId: chargeId(2), on: TODAY });
  const send = (name: RegExp) => async (): Promise<void> => {
    const button = [...panel().querySelectorAll("button")].find((item) => name.test(said(item)));
    await settle(() => button!.click());
  };
  const refund = await late(paid, {
    after: back,
    act: async () => {
      await settle(() => press("O dinheiro foi devolvido"));
      assert.match(text(), /Devolver R\$ 225,00 e deixar em aberto/u);
      await send(/^Confirmar$/u)();
    },
  });
  assert.match(refund, /Este dinheiro já foi devolvido em outra tela/u);
  await settle(() => press("Ver a cobrança"));
  assert.match(text(), /Registrar R\$ 225,00/u);
  await closePage();
  const receipt = await late(open, { after: paid, act: send(/^Registrar/u) });
  assert.match(receipt, /Este recebimento já foi registrado em outra tela/u);
  await closePage();
  const withdrawn = await late(paid, { after: open, act: send(/^Foi lançado errado/u) });
  assert.match(withdrawn, /Este recebimento já foi retirado em outra tela/u);
});

void test("only a part goes back: nothing is typed for the person, and what it leaves is asked", async () => {
  const now = received(studentLedger(), { index: 3, on: YESTERDAY });
  const receipt = now.charges.find(({ id }) => id === chargeId(3))!.receipts[0]!;
  const asked: SaveStudentLedgerInput[] = [];
  await openPage(() => now, {
    onWrite: (_path, input) => {
      asked.push(input as SaveStudentLedgerInput);
      return { data: now };
    },
  });
  await openCharge("10/02/2027");
  await settle(() => press("Devolver só uma parte"));
  assert.equal(fieldOf("Valor devolvido").value, "");
  assert.match(text(), /Até R\$ 225,00/u);
  assert.equal(asked.length, 0);
  await fill("Valor devolvido", "30000");
  assert.equal(asked.length, 0);
  await fill("Valor devolvido", "3000");
  await waitFor("what the server says", () => Boolean(asked.at(-1)?.refunds));
  const { refunds, charges } = asked.at(-1)!;
  assert.deepEqual(
    refunds?.map(({ receiptId, cents, on }) => [receiptId, cents, on]),
    [[receipt.id, 3000, TODAY]],
  );
  assert.deepEqual(
    charges.put[0]!.receipts.map(({ cents }) => cents),
    [19_500],
  );
});

const back = (id: string, cents: number): object => ({
  id,
  on: TODAY,
  cents,
  method: "PIX",
  reference: null,
  reason: "Aula cancelada",
  proofs: [],
});

void test("one refund among others is undone by itself, from its own line", async () => {
  const now = received(studentLedger(), { index: 3, on: YESTERDAY });
  const receipt = now.charges.find(({ id }) => id === chargeId(3))!.receipts[0]!;
  const part: StudentLedger = {
    ...now,
    charges: now.charges.map((charge) =>
      charge.id === chargeId(3)
        ? { ...charge, receipts: [{ ...receipt, cents: receipt.cents - 6500 }] }
        : charge,
    ),
    details: {
      ...now.details,
      payments: {
        ...now.details.payments,
        [receipt.id]: {
          id: receipt.id,
          reference: null,
          payerName: "Mãe Inventada",
          registeredBy: null,
          registeredOn: YESTERDAY,
          proofs: [],
          ...now.details.payments[receipt.id],
          returned: [back(chargeId(91), 2500), back(chargeId(92), 3000), back(chargeId(93), 1000)],
        } as StudentLedger["details"]["payments"][string],
      },
    },
  };
  const asked: SaveStudentLedgerInput[] = [];
  await openPage(() => part, {
    onWrite: (_path, input) => {
      asked.push(input as SaveStudentLedgerInput);
      return { data: part };
    },
  });
  await openCharge("10/02/2027");
  const undo = [...panel().querySelectorAll("button")].filter(
    ({ textContent }) => textContent === "Desfazer",
  );
  assert.equal(undo.length, 3);
  await settle(() => undo[1]!.click());
  assert.match(text(), /R\$ 30,00 devolvidos em 26\/12\/2026/u);
  assert.match(text(), /As outras devoluções ficam como estão/u);
  await waitFor("what the server says", () => asked.length > 0);
  assert.deepEqual(asked.at(-1)!.undoneRefunds, [chargeId(92)]);
  assert.equal(asked.at(-1)!.charges.put[0]!.receipts[0]!.cents, receipt.cents - 3500);
});

void test("a negotiation made elsewhere is told in its order, and holds what it stands on", async () => {
  const now = received(studentLedger(), { index: 3, on: YESTERDAY });
  const paid = now.charges.find(({ id }) => id === chargeId(3))!;
  const { extended: _extended, ...before } = paid;
  const change = {
    id: chargeId(95),
    at: "2026-12-25T12:00:00.000Z",
    text: "Pix recebido",
    undone: false,
    newPayer: null,
    enrollments: [],
    charges: [{ id: paid.id, before: { ...before, receipts: [], extended: null }, after: paid }],
    others: [],
  } as object as StudentLedger["changes"][number];
  const agreed: StudentLedger = {
    ...now,
    charges: now.charges.map((row) => (row.id === paid.id ? { ...row, due: "2027-03-10" } : row)),
    changes: [change],
    details: {
      ...now.details,
      agreements: [
        {
          id: chargeId(96),
          chargeId: paid.id,
          on: TODAY,
          previousDue: paid.due,
          newDue: "2027-03-10",
          reductionCents: 0,
          reason: "Pediu prazo",
          actorName: "Financeiro",
          undone: false,
          at: "2026-12-26T12:00:00.000Z",
          negotiation: chargeId(97),
        },
      ],
    },
  };
  await openPage(() => agreed);
  assert.match(
    said(document.body),
    /Negociação: mensalidade de 10\/03\/2027. Motivo: Pediu prazo/u,
  );
  await settle(() => press("Ver mudanças"));
  assert.match(
    text(),
    /Negociação: mensalidade.*Vencimento: 10\/02\/2027 → 10\/03\/2027\s*Desfazer negociação\s*Pix recebido.*Desfaça a negociação primeiro/u,
  );
});

void test("canceled charges are a filter only when there is one", async () => {
  const now = studentLedger();
  await openPage(() => now);
  assert.doesNotMatch(said(document.body), /Canceladas/u);
  await closePage();
  await openPage(() => ({
    ...now,
    charges: now.charges.map((row) => (row.id === chargeId(3) ? { ...row, canceled: true } : row)),
  }));
  await settle(() => press("Canceladas"));
  assert.ok(rowOf("10/02/2027"));
  assert.equal(rowOf("26/11/2026"), undefined);
});
