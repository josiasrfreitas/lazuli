import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NOTHING_SETTLED, type Charge } from "@lazuli/domain/student-ledger";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { press, settle, type as write, waitFor, type Answer } from "../support/trpc-dom.js";
import {
  calls,
  closePage,
  fill,
  openCharge,
  openPage,
  panel,
  said,
  submit,
} from "../support/student-finance-page.js";
import {
  ENROLLMENT,
  OPEN,
  TODAY,
  chargeId,
  studentLedger,
  tuition,
} from "../support/student-ledger.js";

afterEach(closePage);

/** Keeps what the page sent, and answers as the server does: with exactly that recorded. */
function saving(first: StudentLedger): {
  sent: SaveStudentLedgerInput[];
  read: () => StudentLedger;
  answer: Answer;
} {
  const sent: SaveStudentLedgerInput[] = [];
  let books = first;
  return {
    sent,
    read: () => books,
    answer: (_path, input) => {
      const values = input as SaveStudentLedgerInput;
      sent.push(values);
      const put = new Map(values.charges.put.map((row) => [row.id, row]));
      const periods = new Map(values.enrollments.put.map((row) => [row.id, row]));
      books = {
        ...books,
        version: `after ${sent.length}`,
        charges: books.charges
          .filter(({ id }) => !values.charges.remove.includes(id))
          .map((row) => put.get(row.id) ?? row),
        enrollments: books.enrollments.map((row) => periods.get(row.id) ?? row),
      };
      return { data: books };
    },
  };
}
const list = (): string => said(document.querySelector("tbody")?.closest("table"));
const step = (label: string): Promise<void> =>
  settle(() => panel().querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click());
const dues = (input: SaveStudentLedgerInput): string[] =>
  input.charges.put.map(({ due }) => due).toSorted();
/** What the list showed in pencil is what is there once it is written. */
async function saved(sent: SaveStudentLedgerInput[]): Promise<void> {
  const [before, count] = [list(), sent.length];
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === count + 1);
  assert.equal(list(), before);
}

void test("changing the date of this and the next ones writes what the list showed", async () => {
  const { sent, read, answer } = saving(studentLedger());
  await openPage(read, { onWrite: answer });
  await openCharge("11/01/2027", "Mudar a cobrança");
  await step("Um mês depois");
  assert.match(said(panel()), /2 parcelas passam para o mês seguinte/u);
  assert.doesNotMatch(said(panel()), /salvar ainda não funciona/u);
  await saved(sent);
  assert.deepEqual(dues(sent[0]!), ["2027-02-11", "2027-03-10"]);
});

void test("one alone never changes the end of the enrollment, and says so", async () => {
  const { sent, read, answer } = saving(studentLedger());
  await openPage(read, { onWrite: answer });
  await openCharge("10/02/2027", "Mudar a cobrança");
  await fill("Vencimento", "10/11/2027");
  assert.match(said(panel()), /a matrícula continua até 10\/08\/2027/u);
  await saved(sent);
  assert.deepEqual(dues(sent[0]!), ["2027-11-10"]);
  assert.deepEqual(sent[0]!.enrollments.put, []);
});

void test("the enrollment puts all its open installments off, with the end and the ones that stay", async () => {
  const partial: Charge = tuition(4, {
    due: "2027-03-10",
    receipts: [{ id: chargeId(80), on: TODAY, cents: 10_000, method: "PIX" }],
    settled: NOTHING_SETTLED,
  });
  const agreed: Charge = tuition(5, {
    due: "2027-04-12",
    extended: { on: TODAY, owed: 0, from: "2027-04-12" },
  });
  const { sent, read, answer } = saving(studentLedger([...OPEN.slice(1), partial, agreed]));
  await openPage(read, { onWrite: answer });
  assert.match(said(panel()), /Parcelas em aberto\s*2 parcelas/u);
  assert.match(said(panel()), /a primeira vence em 11\/01\/2027/u);
  assert.match(said(panel()), /parcelas\s*R\$ 450,00/u);
  await step("Um mês depois");
  assert.match(said(panel()), /A primeira passa de 11\/01\/2027 para 11\/02\/2027/u);
  assert.match(said(panel()), /A matrícula passa a ir até 10\/09\/2027|continua até/u);
  assert.match(
    said(panel()),
    /2 ficam na data delas: uma paga em parte, uma com prazo combinado\./u,
  );
  await saved(sent);
  assert.deepEqual(dues(sent[0]!), ["2027-02-11", "2027-03-10"]);
});

void test("with none to put off the enrollment says why, instead of leaving the section out", async () => {
  const receipts = [{ id: chargeId(80), on: TODAY, cents: 10_000, method: "PIX" as const }];
  const partial = tuition(4, { due: "2027-03-10", receipts, settled: NOTHING_SETTLED });
  const agreed = tuition(5, {
    due: "2027-04-12",
    extended: { on: TODAY, owed: 0, from: "2027-04-12" },
  });
  await openPage(() => studentLedger([partial, agreed]));
  assert.match(said(panel()), /Parcelas em aberto/u);
  assert.match(
    said(panel()),
    /2 ficam na data delas: uma paga em parte, uma com prazo combinado\. Para mudar a data de uma delas, abra a parcela\./u,
  );
  assert.equal(panel().querySelector('[aria-label="Um mês depois"]'), null);
});

void test("an overdue one put off by the enrollment asks why, and each answer writes its own", async () => {
  const { sent, read, answer } = saving(studentLedger());
  await openPage(read, { onWrite: answer });
  await step("Um mês depois");
  // 26/11 goes to 26/12, which is today: nothing to ask.
  assert.doesNotMatch(said(panel()), /Por que mudou/u);
  await step("Um mês depois");
  assert.match(said(panel()), /Dei mais prazo/u);
  await settle(() => press("A data estava errada"));
  await saved(sent);
  const first = sent[0]!.charges.put.find(({ id }) => id === chargeId(1))!;
  assert.deepEqual([first.due, first.extended], ["2027-01-26", null]);
  assert.match(sent[0]!.text, /A data estava errada/u);
});

void test("not charging and deleting say what each leaves, before anything is written", async () => {
  const { sent, read, answer } = saving(studentLedger());
  await openPage(read, { onWrite: answer });
  await openCharge("10/02/2027", "Mudar a cobrança");
  // Under a name of their own, so they are not taken for part of the form above.
  assert.match(said(panel()), /Esta mensalidade\s*Não cobrar\s*Excluir/u);
  await settle(() => press("Excluir"));
  assert.equal(sent.length, 0);
  assert.match(said(panel()), /Sai da lista.*Fica só no histórico/u);
  await settle(() => press("Voltar"));
  await settle(() => press("Não cobrar"));
  assert.match(said(panel()), /continua na lista como cancelada/u);
  await fill("Motivo", "Combinado");
  await saved(sent);
  assert.equal(sent[0]!.charges.put[0]?.canceled, true);
  await waitFor("the panel", () => said(panel()).includes("Reativar"));
  await settle(() => press("Reativar"));
  await waitFor("the way back", () => sent.length === 2);
  assert.equal(sent[1]!.charges.put[0]?.canceled, false);
});

void test("removes a fee with its reason and the ledger version that was seen", async () => {
  const fee = tuition(2, { due: "2027-01-11", kind: "ENROLLMENT_FEE" });
  const ledger = studentLedger([fee]);
  const { sent, read, answer } = saving(ledger);
  await openPage(read, { onWrite: answer });
  await openCharge("11/01/2027", "Mudar a cobrança");
  await settle(() => press("Excluir"));
  assert.equal(submit().disabled, true);
  await fill("Motivo", "Lançada por engano");
  await settle(() => submit().click());
  await waitFor("the removal", () => sent.length === 1);
  assert.deepEqual(sent[0]!.charges.remove, [fee.id]);
  assert.equal(sent[0]!.version, ledger.version);
  assert.match(sent[0]!.text, /Lançada por engano/u);
});

void test("a charge with money in stays active, and deleting it takes the money along", async () => {
  const partial = tuition(2, {
    due: "2027-01-11",
    receipts: [{ id: chargeId(80), on: TODAY, cents: 10_000, method: "PIX" }],
    settled: NOTHING_SETTLED,
  });
  await openPage(() => studentLedger([partial]));
  await openCharge("11/01/2027", "Mudar a cobrança");
  await settle(() => press("Não cobrar"));
  assert.match(said(panel()), /continua ativa por causa dos R\$ 100,00 que ficaram pagos/u);
  assert.equal(submit().disabled, true);
  await settle(() => press("Voltar"));
  await settle(() => press("Excluir"));
  assert.match(said(panel()), /O recebimento de R\$ 100,00 sai junto\. Ao desfazer/u);
});

const part = (index: number, due: string): Charge =>
  tuition(index, { due, kind: "MATERIAL", description: "Livro 1", enrollmentId: null });

void test("the installments of one sale leave together, and the book is asked about", async () => {
  const books = studentLedger([part(2, "2027-01-11"), part(3, "2027-02-10")]);
  books.details.sales = { [chargeId(2)]: chargeId(70), [chargeId(3)]: chargeId(70) };
  const { sent, read, answer } = saving(books);
  await openPage(read, { onWrite: answer });
  await openCharge("11/01/2027", "Mudar a cobrança");
  assert.match(said(panel()), /Esta cobrança do livro\s*Não cobrar\s*Excluir/u);
  await settle(() => press("Não cobrar"));
  assert.doesNotMatch(said(panel()), /O aluno fica com o livro/u);
  await settle(() => press("A venda inteira, 2 parcelas"));
  assert.match(said(panel()), /O aluno fica com o livro/u);
  await fill("Motivo", "Desistiu");
  await saved(sent);
  assert.deepEqual(
    sent[0]!.charges.put.map(({ canceled }) => canceled),
    [true, true],
  );
});

void test("a contract changed after it was signed says so, with what was signed", async () => {
  const books = studentLedger();
  books.details.contracts = {
    [ENROLLMENT]: {
      payer: { id: chargeId(60), name: "Pagadora Inventada" },
      signedOn: "2026-08-10",
      signatureVersion: 1,
      signedPlan: { count: 12, totalCents: 300_000, endsOn: "2027-08-10" },
      scholarshipPct: 0,
      scholarshipAgreement: null,
    },
  };
  await openPage(() => books);
  assert.match(said(panel()), /Com mudanças depois da assinatura/u);
  assert.match(said(panel()), /12 parcelas, R\$ 3\.000,00 no total, até 10\/08\/2027/u);
});

const ROOM = { id: chargeId(51), name: "Turma A", semesterId: chargeId(52) };
const chooseRoom = async (): Promise<void> => {
  await settle(() => panel().querySelector<HTMLInputElement>("input[name=ledger-class]")!.focus());
  await waitFor("the classes", () => document.querySelector("[role=option]") !== null);
  await settle(() => document.querySelector<HTMLElement>("[role=option]")!.click());
};

void test("the first class is saved to the enrollment it was asked for", async () => {
  const { sent, read, answer } = saving(studentLedger(undefined, { classes: [ROOM] }));
  await openPage(read, {
    onWrite: answer,
    answers: { "semesterOrganization.studentIntent": [] },
  });
  await settle(() => press("Escolher turma"));
  await waitFor("the class", () => panel().querySelector("input[name=ledger-class]") !== null);
  assert.equal(submit().disabled, true);
  await chooseRoom();
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  const [put] = sent[0]!.enrollments.put;
  assert.equal(put!.id, ENROLLMENT);
  assert.deepEqual(
    put!.classes.map(({ classId, from, to }) => [classId, from, to]),
    [[ROOM.id, TODAY, null]],
  );
  assert.equal(sent[0]!.sheet?.enrollmentId, ENROLLMENT);
  assert.deepEqual(sent[0]!.charges, { put: [], remove: [] });
  await waitFor("the enrollment", () => said(panel()).includes("Trocar de turma"));
});

void test("a link that asks for a class opens it for the enrollment, or a new one", async () => {
  const answers = { "semesterOrganization.studentIntent": [] };
  await openPage(() => studentLedger(undefined, { classes: [ROOM] }), {
    search: "?escolherTurma=1",
    answers,
  });
  assert.match(said(panel()), /Escolher turma/u);
  await closePage();
  await openPage(() => studentLedger([], { enrollments: [] }), {
    search: "?escolherTurma=1",
    answers,
  });
  await waitFor("the sheet", () =>
    said(document.querySelector("[role=dialog]")).includes("Nova matrícula"),
  );
});

void test("another class is chosen in the move that saves", async () => {
  const read = studentLedger();
  const classes = [
    { id: chargeId(50), classId: chargeId(51), name: "Turma A", from: "2026-09-01", to: null },
  ];
  read.enrollments = read.enrollments.map((row) => ({ ...row, classes }));
  await openPage(() => read);
  await settle(() => press("Trocar de turma"));
  await waitFor("the move", () => calls.includes("continuity.read"));
  assert.match(said(document.querySelector("[role=dialog]")), /Trocar de turma/u);
});

/** Four of R$ 300 with R$ 350 received in the first: R$ 50 of the second are already paid. */
function creditAhead(): Charge[] {
  const receipt = { id: chargeId(80), on: TODAY, cents: 35_000, method: "PIX" };
  const each = (index: number, { due, ...patch }: Partial<Charge> & Pick<Charge, "due">): Charge =>
    tuition(index, { due, cents: 30_000, own: { punctuality: 0 }, ...patch });
  return [
    each(1, {
      due: "2027-01-11",
      receipts: [receipt],
      settled: { ...NOTHING_SETTLED, excess: 5000 },
    }),
    each(2, { due: "2027-02-10", credits: [{ from: chargeId(1), cents: 5000 }] }),
    each(3, { due: "2027-03-10" }),
    each(4, { due: "2027-04-12" }),
  ];
}

void test("the panel separates the enrollment total from the on-time price", async () => {
  await openPage(() => studentLedger());
  assert.match(said(panel()), /3 mensalidades\s*R\$ 750,00/u);
  assert.match(said(panel()), /Total da matrícula\s*R\$ 750,00/u);
  assert.match(said(panel()), /R\$ 675,00 pagando sempre em dia/u);
});

void test("what the enrollment says is open is what is still owed, with the credit taken off", async () => {
  await openPage(() => studentLedger(creditAhead()));
  assert.match(said(panel()), /Parcelas em aberto\s*3 parcelas/u);
  assert.match(said(panel()), /3 parcelas\s*R\$ 850,00/u);
  assert.match(said(panel()), /Total da matrícula\s*R\$ 1.200,00/u);
  assert.doesNotMatch(said(panel()), /pagando sempre em dia/u);
});

void test("an ended enrollment counts what is missing of the one paid in part", async () => {
  const partial = tuition(4, {
    due: "2027-03-10",
    receipts: [{ id: chargeId(80), on: TODAY, cents: 10_000, method: "PIX" }],
    settled: NOTHING_SETTLED,
    own: { punctuality: 0 },
  });
  const ledger = studentLedger([...creditAhead(), { ...partial, id: chargeId(5) }]);
  const [enrollment] = ledger.enrollments;
  await openPage(() => ({ ...ledger, enrollments: [{ ...enrollment!, endedOn: TODAY }] }));
  assert.match(said(panel()), /Em aberto nesta matrícula: R\$ 1\.000,00/u);
});

const boxes = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>("tbody [role=checkbox]"),
];

void test("charges picked one by one stay picked together, with what is owed of them", async () => {
  await openPage(() => studentLedger(creditAhead()));
  await settle(() => boxes()[2]!.click());
  await settle(() => boxes()[3]!.click());
  assert.match(said(panel()), /2 cobranças/u);
  assert.match(said(panel()), /R\$ 550,00 em aberto/u);
});

void test("a change left half typed waits in the page, is said when it is back, and can be dropped", async () => {
  const { sent, read, answer } = saving(studentLedger());
  await openPage(read, { onWrite: answer });
  await openCharge("10/02/2027", "Mudar a cobrança");
  await fill("Valor", "R$ 275,00");
  await settle(() => press("Fechar"));
  assert.doesNotMatch(JSON.stringify({ ...globalThis.sessionStorage }), /edit:/u);
  await openCharge("10/02/2027", "Mudar a cobrança");
  assert.match(said(panel()), /Ficou guardado/u);
  await settle(() => press("Descartar"));
  await settle(() => press("Fechar"));
  await openCharge("10/02/2027", "Mudar a cobrança");
  assert.doesNotMatch(said(panel()), /Ficou guardado/u);
  await fill("Valor", "R$ 275,00");
  await settle(() => press("Fechar"));
  await openCharge("10/02/2027", "Mudar a cobrança");
  await fill("Motivo", "Combinado com a família");
  await saved(sent);
  assert.equal(sent[0]!.charges.put[0]!.cents, 27_500);
  await waitFor("the draft to go", () => !said(panel()).includes("Ficou guardado"));
});

void test("a new charge left half typed waits in the page until it is launched or dropped", async () => {
  await openPage(() => studentLedger());
  const add = async (): Promise<void> => {
    await settle(() => press("Lançar cobrança"));
    await waitFor("the panel", () => said(panel()).includes("Em quantas vezes"));
  };
  await add();
  await settle(() =>
    [...panel().querySelectorAll("button")].find((item) => said(item) === "Outra")!.click(),
  );
  await fill("Descrição", "Passeio");
  await settle(() => press("Fechar"));
  await add();
  assert.match(said(panel()), /Ficou guardado/u);
  assert.match(said(panel()), /Descrição/u);
  await settle(() => press("Descartar"));
  await settle(() => press("Fechar"));
  await add();
  assert.doesNotMatch(said(panel()), /Ficou guardado/u);
});

void test("the panel of the enrollment closes, and choosing the enrollment opens it again", async () => {
  await openPage(() => studentLedger());
  assert.match(said(panel()), /Matrícula 2026\.2/u);
  await settle(() => press("Fechar"));
  assert.equal(document.querySelector("aside"), null);
  await settle(() => press("Matrícula 2026.210/08/2026 a 10/08/2027"));
  assert.match(said(panel()), /Matrícula 2026\.2/u);
});

const lines = (): string[] =>
  [...document.querySelectorAll("tbody tr:not([data-group])")].map((row) => said(row));

void test("the tuition comes first, and a quiet line tells it from the other charges", async () => {
  const book = tuition(4, { due: "2026-12-15", kind: "MATERIAL", description: "Livro 1" });
  await openPage(() => studentLedger([book, ...OPEN]));
  assert.equal(lines()[3], "Outras cobranças");
  assert.match(lines()[4]!, /^Livro/u);
  await closePage();
  for (const only of [[book], OPEN]) {
    await openPage(() => studentLedger(only));
    assert.equal(lines().includes("Outras cobranças"), false);
    await closePage();
  }
});

void test("a payment method is created from the menu, and the receipts offer it", async () => {
  const sent: object[] = [];
  await openPage(() => studentLedger(), {
    onWrite: (path, input) => {
      sent.push([path, input]);
      return { data: { code: "CUSTOM_1", name: "Cheque", allowsExternalInstallments: false } };
    },
  });
  await settle(() => press("Outras ações"));
  await settle(() => press("Criar forma de pagamento"));
  await waitFor("the window", () => document.querySelector("[name=payment-method-name]") !== null);
  await settle(() => write("[name=payment-method-name]", "cheque"));
  await settle(() =>
    document.querySelector<HTMLInputElement>("[name=payment-method-name]")!.form!.requestSubmit(),
  );
  await waitFor("the end", () => document.querySelector("[name=payment-method-name]") === null);
  assert.deepEqual(sent, [["finance.createPaymentMethod", { name: "Cheque" }]]);
});
