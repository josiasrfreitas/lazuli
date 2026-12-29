import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type {
  LedgerCharge as Charge,
  SaveStudentLedgerInput,
  StudentLedger,
} from "@lazuli/validators";
import { press, settle, waitFor, type Answer } from "../support/trpc-dom.js";
import {
  calls,
  check,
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
import {
  OPEN,
  STUDENT,
  TODAY,
  chargeId,
  paid,
  studentLedger,
  tuition,
} from "../support/student-ledger.js";

const { typedDraft } = await import("../../src/lib/typed-drafts.js");
afterEach(closePage);

/** Writes what the page sent, as the server does, and remembers every request. */
function server(first: StudentLedger = studentLedger()): {
  books: { now: StudentLedger; sent: SaveStudentLedgerInput[] };
  answer: Answer;
} {
  const books = { now: first, sent: [] as SaveStudentLedgerInput[] };
  const answer: Answer = (_path, input) => {
    const values = input as SaveStudentLedgerInput;
    books.sent.push(values);
    const put = new Map(values.charges.put.map((row) => [row.id, row]));
    const charges = books.now.charges.map((row) => put.get(row.id) ?? row);
    books.now = { ...books.now, charges, version: `v${books.sent.length}` };
    return { data: books.now };
  };
  return { books, answer };
}
const landed = (due: string, words: RegExp): Promise<void> =>
  waitFor(String(words), () => words.test(said(rowOf(due))) && !submitBusy());
const submitBusy = (): boolean => panel()?.querySelector("[aria-busy=true]") !== null;
const typed = (label: string): string => fieldOf(label).value.replaceAll("\u00A0", " ");

void test("two clicks write one receipt, and the page moves on by itself", async () => {
  const { books, answer } = server();
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("11/01/2027");
  await settle(() => {
    const form = panel() as HTMLFormElement;
    form.requestSubmit();
    form.requestSubmit();
  });
  await landed("11/01/2027", /225,00 em 26\/12\/2026.*Paga/u);
  await waitFor("the receipt", () => said(panel()).includes("Retirar recebimento"));
  assert.equal(books.sent.length, 1);
  const [charge] = books.sent[0]!.charges.put;
  assert.deepEqual(
    [books.sent[0]!.charges.put.length, charge?.receipts[0]?.cents, charge?.settled?.punctual],
    [1, 22_500, 2500],
  );
});

const tooSoon: Answer = () => ({ refused: "O dia ainda não chegou." });

void test("a refusal says why and keeps what was typed", async () => {
  await openPage(() => studentLedger(), { onWrite: tooSoon });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "10000");
  await settle(() => submit().click());
  await waitFor("the reason", () => said(panel()).includes("O dia ainda não chegou."));
  assert.match(typed("Valor recebido"), /100,00/u);
  assert.equal(submit().disabled, false);
});

void test("a refusal leaves once the answer is another one, typed or chosen", async () => {
  await openPage(() => studentLedger(), { onWrite: tooSoon });
  await openCharge("26/11/2026");
  const refuse = async (): Promise<void> => {
    await settle(() => submit().click());
    await waitFor("the reason", () => said(panel()).includes("O dia ainda não chegou."));
  };
  await refuse();
  await fill("Valor recebido", "10000");
  assert.doesNotMatch(said(panel()), /O dia ainda não chegou/u);
  await refuse();
  await settle(() => press("Usar a data do vencimento"));
  assert.doesNotMatch(said(panel()), /O dia ainda não chegou/u);
});

void test("a conflict shows the values of now and keeps what was typed", async () => {
  let now = studentLedger();
  const onWrite: Answer = () => {
    now = studentLedger([OPEN[0]!, tuition(2, { due: "2027-01-11", cents: 30_000 }), OPEN[2]!], {
      version: "two",
    });
    return { refused: "Mudou em outra tela.", code: "CONFLICT" };
  };
  await openPage(() => now, { onWrite });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "10000");
  await settle(() => submit().click());
  await waitFor("the value of now", () => said(rowOf("11/01/2027")).includes("300,00"));
  assert.match(said(panel()), /Mudou em outra tela/u);
  assert.match(typed("Valor recebido"), /100,00/u);
});

void test("an answer that was lost is looked for, and the receipt appears once", async () => {
  const { books, answer } = server();
  const asked: string[] = [];
  const onWrite: Answer = (path, input) => {
    if (path !== "finance.studentLedgerCommand") return answer(path, input);
    const { commandId } = input as { commandId: string };
    asked.push(commandId);
    return { data: { saved: books.sent.some((sent) => sent.commandId === commandId) } };
  };
  await openPage(() => books.now, { onWrite });
  await openCharge("11/01/2027");
  const online = globalThis.fetch;
  let lost = 0;
  globalThis.fetch = async (target, init) => {
    const response = await online(target, init);
    if (init?.method !== "POST") return response;
    lost += 1;
    throw new TypeError("the connection dropped");
  };
  await settle(() => submit().click());
  await landed("11/01/2027", /Paga/u);
  globalThis.fetch = online;
  assert.deepEqual([lost, books.sent.length], [1, 1]);
  assert.deepEqual(asked, [books.sent[0]!.commandId]);
  assert.doesNotMatch(said(panel()), /Não entrou nada/u);
});

void test("nothing is said to have failed before looking, and trying again is the same write", async () => {
  const { books, answer } = server();
  await openPage(() => books.now, {
    onWrite: answer,
    answers: { "finance.studentLedgerCommand": { saved: false } },
  });
  await openCharge("11/01/2027");
  const online = globalThis.fetch;
  const lost: string[] = [];
  globalThis.fetch = (target, init) => {
    if (init?.method !== "POST") return online(target, init);
    lost.push(typeof init.body === "string" ? init.body : "");
    return Promise.reject(new TypeError("offline"));
  };
  await settle(() => submit().click());
  await waitFor("the doubt", () => said(panel()).includes("Ainda não confirmamos"));
  await waitFor("the answer", () => said(panel()).includes("Não entrou nada"));
  globalThis.fetch = online;
  await settle(() => submit().click());
  await landed("11/01/2027", /Paga/u);
  assert.ok(lost[0]?.includes(books.sent[0]!.commandId));
});

void test("the surplus pays a charge of another student in the same payment", async () => {
  const other = tuition(70, { due: "2026-12-30", enrollmentId: null, cents: 8000, kind: "OTHER" });
  const { books, answer } = server();
  books.now.details.payer = { id: chargeId(80), name: "Responsável Inventada" };
  const row = {
    studentId: chargeId(81),
    studentName: "Irmão Inventado",
    version: "sibling",
    charge: other,
    enrollment: null,
    timeline: {
      nominalCents: 8000,
      terms: { dueDate: other.due, monthlyPct: 0, discountPct: 0 },
      payments: [],
      refunds: [],
      principalAdjustments: [],
      chargeAdjustments: [],
      postedInterest: [],
      suspensions: [],
      grantDates: [],
    },
  };
  await openPage(() => books.now, {
    onWrite: answer,
    answers: { "finance.payerOpenCharges": [row] },
  });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "33000");
  // The overdue one comes chosen, and gives way when the person says so.
  await check("26/11/2026");
  await check("Irmão Inventado");
  await settle(() => submit().click());
  await landed("11/01/2027", /Paga/u);
  const { charges, payments, others = [] } = books.sent[0]!;
  assert.deepEqual(
    others.map(({ chargeId: id, version, receipt }) => [id, version, receipt.cents]),
    [[other.id, "sibling", 8000]],
  );
  const own = charges.put[0]!.receipts[0]!;
  assert.deepEqual([own.cents, own.on], [25_000, TODAY]);
  assert.deepEqual(payments?.[0]?.receiptIds, [own.id, others[0]!.receipt.id]);
});

void test("a corrected receipt is still the same one", async () => {
  const first = studentLedger([...OPEN, paid(4, { due: "2026-10-26" })]);
  const { books, answer } = server(first);
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("26/10/2026");
  await settle(() => press("Corrigir"));
  await fill("Dia em que entrou", "20/10/2026");
  await settle(() => submit().click());
  await landed("26/10/2026", /em 20\/10\/2026/u);
  const receipts = books.sent[0]!.charges.put[0]!.receipts;
  assert.deepEqual(
    receipts.map(({ id, on }) => [id, on]),
    [[first.charges.at(-1)!.receipts[0]!.id, "2026-10-20"]],
  );
});

void test("undoing waits for the server before the list changes", async () => {
  const after = paid(2, { due: "2027-01-11" });
  const first = studentLedger([OPEN[0]!, after, OPEN[2]!]);
  first.changes = [
    {
      id: chargeId(60),
      at: "2026-12-26T12:00:00.000Z",
      text: "Recebido: R$ 225,00",
      undone: false,
      enrollments: [],
      charges: [{ id: after.id, before: first.charges[0]!, after: first.charges[1]! }],
      others: [],
    },
  ];
  let now = first;
  const paths: string[] = [];
  const onWrite: Answer = (path) => {
    paths.push(path);
    now = studentLedger(OPEN, { version: "two" });
    return { data: now };
  };
  await openPage(() => now, { onWrite });
  await settle(() => press("Desfazer"));
  await waitFor("the open charge", () => !said(rowOf("11/01/2027")).includes("Paga"));
  assert.deepEqual(paths, ["finance.revertStudentLedger"]);
});

void test("a date that cannot be read or has not come is not saved", async () => {
  const { books, answer } = server();
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("11/01/2027");
  await fill("Dia em que entrou", "15/01/2062");
  assert.match(said(panel()), /Essa data ainda não chegou/u);
  assert.equal(submit().disabled, true);
  await fill("Dia em que entrou", "31/02/2026");
  await settle(() =>
    fieldOf("Dia em que entrou").dispatchEvent(
      new globalThis.window.FocusEvent("focusout", { bubbles: true }),
    ),
  );
  assert.equal(submit().disabled, true);
  assert.equal(typed("Dia em que entrou"), "31/02/2026");
  assert.equal(books.sent.length, 0);
});

void test("what was typed waits while another charge is open, and can be started again", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  await fill("Valor recebido", "10000");
  await openCharge("10/02/2027");
  assert.doesNotMatch(said(panel()), /Continuando o que você digitou/u);
  assert.match(typed("Valor recebido"), /225,00/u);
  await openCharge("11/01/2027");
  assert.match(typed("Valor recebido"), /100,00/u);
  assert.match(said(rowOf("11/01/2027")), /100,00/u);
  await settle(() => press("Descartar"));
  assert.match(typed("Valor recebido"), /225,00/u);
  await openCharge("10/02/2027");
  await openCharge("11/01/2027");
  assert.doesNotMatch(said(panel()), /Continuando o que você digitou/u);
});

void test("what was typed is over once it is saved", async () => {
  const { books, answer } = server();
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "10000");
  await settle(() => submit().click());
  await landed("11/01/2027", /Parcial/u);
  await openCharge("11/01/2027");
  await settle(() => press("Receber o que falta"));
  assert.doesNotMatch(said(panel()), /Continuando o que você digitou/u);
});

void test("a surplus settles what is late first, and only the rest goes ahead", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  // R$ 250,00 of its own, the late one with fees, and R$ 125,00 that nothing late explains.
  await fill("Valor recebido", "60750");
  assert.match(said(panel()), /Paga esta e novembro, e abate R\$ 125,00 de fevereiro de 2027\./u);
  assert.match(said(rowOf("26/11/2026")), /257,50.*Paga/u);
  await fill("Valor recebido", "35000");
  assert.match(said(panel()), /Paga esta e abate R\$ 125,00 de novembro\./u);
});

void test("money that came in from another screen does not take what was typed here", async () => {
  let now = studentLedger();
  const onWrite: Answer = () => {
    const receipt = { id: chargeId(60), on: TODAY, cents: 3721, method: "PIX" };
    const part = tuition(2, {
      due: "2027-01-11",
      receipts: [receipt],
      settled: { punctual: 0, lateFee: 0, interest: 0, forgiven: 0, excess: 0, pending: 0 },
    });
    now = studentLedger([OPEN[0]!, part, OPEN[2]!], { version: "two" });
    return { refused: "Mudou em outra tela.", code: "CONFLICT" };
  };
  await openPage(() => now, { onWrite });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "5997");
  await settle(() => submit().click());
  await waitFor("the balance of now", () => said(panel()).includes("agora faltam"));
  assert.match(typed("Valor recebido"), /59,97/u);
  assert.match(said(panel()), /Mudou em outra tela/u);
  await openCharge("10/02/2027");
  await openCharge("11/01/2027");
  assert.match(typed("Valor recebido"), /59,97/u);
});

void test("the history names everybody a payment reached and what going back takes from each", async () => {
  const before = tuition(70, { due: "2026-12-30", cents: 19_800 });
  const receipt = { id: chargeId(71), on: TODAY, cents: 19_800, method: "PIX" };
  const own = paid(2, { due: "2027-01-11" });
  const change = {
    id: chargeId(90),
    at: "2026-12-26T12:00:00.000Z",
    text: "Recebimento",
    undone: false,
    enrollments: [],
    charges: [{ id: own.id, before: OPEN[1]!, after: own }],
    others: [
      {
        studentId: chargeId(81),
        studentName: "Irmão Inventado",
        before,
        after: { ...before, receipts: [receipt] },
      },
    ],
  };
  const later = { ...change, id: chargeId(91), text: "Outra", charges: [], others: [] };
  await openPage(() =>
    studentLedger([OPEN[0]!, own, OPEN[2]!], {
      changes: [change, later] as StudentLedger["changes"],
    }),
  );
  await settle(() => press("Ver mudanças"));
  assert.match(
    said(document.querySelector("aside")),
    /Voltar para antes daqui.*Aluna Inventada: menos R\$ 225,00; Irmão Inventado: menos R\$ 198,00/u,
  );
  assert.match(said(document.querySelector("aside")), /Irmão Inventado, recebido.*198,00/u);
});

void test("undoing says what a charge comes to when the contract was edited since", async () => {
  const now = tuition(1, {
    due: "2027-01-26",
    extended: { on: TODAY, owed: 250, from: "2027-01-26" },
  });
  const change = {
    id: chargeId(90),
    at: "2026-12-26T12:00:00.000Z",
    text: "Dei mais prazo",
    undone: false,
    enrollments: [],
    charges: [{ id: now.id, before: OPEN[0]!, after: now }],
    others: [],
  };
  const known = studentLedger([now, OPEN[1]!, OPEN[2]!], {
    changes: [change] as StudentLedger["changes"],
  });
  const edit = {
    id: chargeId(91),
    contractId: chargeId(92),
    reason: "Novas condições",
    changes: null,
    undone: false,
    isUndo: false,
    enrollmentId: now.enrollmentId!,
    at: "2026-12-26T13:00:00.000Z",
    on: TODAY,
    terms: "ALL" as const,
  };
  let read = known;
  await openPage(() => read);
  await settle(() => press("Ver mudanças"));
  assert.doesNotMatch(said(document.querySelector("aside")), /Com as condições de hoje/u);
  await closePage();
  read = { ...known, details: { ...known.details, contractEdits: [edit] } };
  await openPage(() => read);
  await settle(() => press("Ver mudanças"));
  // The amount, the late fee and the interest of one month.
  assert.match(
    said(document.querySelector("aside")),
    /Com as condições de hoje, Mensalidade de 26\/11\/2026 fica em R\$ 257,50\./u,
  );
});

const EDIT = {
  id: chargeId(91),
  contractId: chargeId(92),
  enrollmentId: OPEN[0]!.enrollmentId!,
  reason: "Pedido da família",
  changes: "Parcela 1: vencimento de 10/01/2027 para 15/01/2027; Parcela 2: cancelada",
  undone: false,
  isUndo: false,
  at: "2026-12-26T13:00:00.000Z",
  on: TODAY,
  terms: null,
};
for (const { blocker, undone } of [
  { blocker: null, undone: false },
  { blocker: "Parcela 1 recebeu pagamento depois desta alteração.", undone: false },
  { blocker: null, undone: true },
])
  void test(`what was done in Editar contrato is in the list: ${undone ? "undone" : (blocker ?? "can go back")}`, async () => {
    const base = studentLedger(OPEN);
    const ledger = { ...base, details: { ...base.details, contractEdits: [{ ...EDIT, undone }] } };
    await openPage(() => ledger, {
      answers: {
        "finance.contractRestructureHistory": [
          { id: EDIT.id, undoBlockedBy: undone ? "Já desfeita." : blocker },
        ],
      },
    });
    // The newest deed is under the list, without a way back that skips what the contract says.
    assert.equal(said(document.body).includes("Pedido da família"), !undone);
    await settle(() => press("Ver mudanças"));
    const list = document.querySelector("aside")!;
    assert.match(said(list), /Editar contrato, .*Motivo: Pedido da família/u);
    assert.match(said(list), /para 15\/01\/2027/u);
    const undo = (): HTMLButtonElement | undefined =>
      [...list.querySelectorAll("button")].find((row) => said(row) === "Desfazer");
    // Why it cannot go back comes after the list.
    if (blocker) await waitFor("the reason", () => said(list).includes(blocker));
    const button = undo();
    assert.equal(button !== undefined, !undone && blocker === null);
    if (undone) assert.match(said(list), /Alteração do contrato desfeita/u);
    if (!button) return;
    await settle(() => button.click());
    assert.ok(calls.includes("finance.undoContractRestructure"));
  });

void test("money given back and a receipt written by mistake are two different things", async () => {
  const { books, answer } = server(
    studentLedger([OPEN[0]!, paid(2, { due: "2027-01-11" }), OPEN[2]!]),
  );
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("11/01/2027");
  await settle(() => press("O dinheiro foi devolvido"));
  assert.equal(books.sent.length, 0);
  assert.match(said(panel()), /Vazio, fica “Sem motivo informado”/u);
  assert.match(said(panel()), /Devolver R\$ 225,00 e deixar em aberto/u);
  await settle(() => press("Confirmar"));
  await waitFor("the save", () => books.sent.length === 1);
  const [{ charges, refunds, text } = { charges: null }] = books.sent;
  assert.deepEqual([charges?.put[0]?.receipts[0]?.cents, refunds?.[0]?.cents], [0, 22_500]);
  assert.equal(refunds?.[0]?.reason, "Sem motivo informado");
  assert.match(text ?? "", /Motivo: Sem motivo informado/u);
});

for (const { choose, told, check: assertSaved } of [
  {
    choose: ["Cancelar"],
    told: "Devolver R$ 225,00 e cancelar a parcela",
    check: ({ canceled }: Charge) => assert.equal(canceled, true),
  },
  {
    choose: ["Nova data", "Um mês depois"],
    told: "Devolver R$ 225,00 e mudar para 11/02/2027",
    check: ({ canceled, due }: Charge) => assert.deepEqual([canceled, due], [false, "2027-02-11"]),
  },
])
  void test(`the refund and its destination go in one save: ${choose[0]}`, async () => {
    const { books, answer } = server(
      studentLedger([OPEN[0]!, paid(2, { due: "2027-01-11" }), OPEN[2]!]),
    );
    await openPage(() => books.now, { onWrite: answer });
    await openCharge("11/01/2027");
    await settle(() => press("O dinheiro foi devolvido"));
    await fill("Motivo (opcional)", "Mudou de cidade");
    for (const name of choose) await settle(() => press(name));
    assert.ok(said(panel()).includes(told));
    await settle(() => press("Confirmar"));
    await waitFor("the save", () => books.sent.length === 1);
    const [sent] = books.sent;
    const row = sent!.charges.put.find(({ id }) => id === chargeId(2))!;
    assertSaved(row);
    assert.equal(row.receipts[0]?.cents, 0);
    assert.equal(sent!.refunds?.[0]?.reason, "Mudou de cidade");
    assert.match(sent!.text, /Motivo: Mudou de cidade/u);
    await waitFor("the draft to go", () => typedDraft(STUDENT, `refund:${chargeId(2)}`) === null);
  });

void test("a mistake goes at once, without a reason, and closes the box that was open", async () => {
  const { books, answer } = server(
    studentLedger([OPEN[0]!, paid(2, { due: "2027-01-11" }), OPEN[2]!]),
  );
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("11/01/2027");
  await settle(() => press("O dinheiro foi devolvido"));
  await fill("Motivo (opcional)", "Era de outro aluno");
  await settle(() => press("Foi lançado errado"));
  await waitFor("the save", () => books.sent.length === 1);
  assert.deepEqual(books.sent[0]!.charges.put[0]?.receipts, []);
  assert.equal(books.sent[0]!.refunds, undefined);
  assert.doesNotMatch(books.sent[0]!.text, /Motivo/u);
  await waitFor("the draft to go", () => typedDraft(STUDENT, `refund:${chargeId(2)}`) === null);
});

void test("a day the calendar does not have is named, and an old one can still be registered", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  await fill("Dia em que entrou", "01/01/2027");
  assert.match(said(panel()), /ainda não chegou/u);
  await fill("Dia em que entrou", "31/0");
  assert.doesNotMatch(said(panel()), /ainda não chegou/u);
  await fill("Dia em que entrou", "01/01/1926");
  assert.match(said(panel()), /muitos anos atrás/u);
  assert.equal(submit().disabled, false);
});
