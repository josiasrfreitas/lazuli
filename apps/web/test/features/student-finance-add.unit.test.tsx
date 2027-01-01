import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Charge } from "@lazuli/domain/student-ledger";
import {
  saveStudentLedgerInputSchema,
  type SaveStudentLedgerInput,
  type StudentLedger,
} from "@lazuli/validators";
import {
  press,
  settle,
  type as write,
  waitFor,
  type Answer,
  type Wire,
} from "../support/trpc-dom.js";
import {
  check,
  closePage,
  fieldOf,
  fill,
  leave,
  openPage,
  panel,
  rowOf,
  said,
  submit,
} from "../support/student-finance-page.js";
import {
  ENROLLMENT,
  OPEN,
  STUDENT,
  chargeId,
  paid,
  studentLedger,
  tuition,
} from "../support/student-ledger.js";

const { ADD_KEY } = await import("../../src/features/students/finance/kept.js");
const { keepTyped } = await import("../../src/lib/typed-drafts.js");
afterEach(closePage);

const [BOOK, OWNED] = [chargeId(41), chargeId(42)];
const PAYER = { id: chargeId(43), name: "Responsável Inventado" };
const SOLD = { stageId: OWNED, name: "Livro 1", orderId: chargeId(44), on: "2026-08-10" };
const stage = (id: string, name: string): object => ({
  id,
  name,
  internalCode: name.slice(-1),
  sequence: 1,
  trackId: chargeId(45),
  track: { name: "Trilha inventada", ageGroup: "ADULT", productLine: null },
});
const answers: Record<string, Wire> = {
  "finance.contractMaterialOptions": [stage(OWNED, "Livro 1"), stage(BOOK, "Livro 2")],
  "finance.readMaterialPrice": {
    child: { cashCents: 20_000, version: "1" },
    adult: { cashCents: 30_000, version: "1" },
    cardFeeRates: {},
  },
  "finance.studentBooks": {
    groups: [],
    planned: [],
    soldStageIds: [OWNED],
    suggestedStageId: BOOK,
  },
  "finance.payersWithDocument": [],
  "students.byId": {
    guardian: {
      fullName: "Tia Inventada",
      documentType: "CPF",
      documentNumber: "529.982.247-25",
      phone: "82999990000",
      email: null,
    },
    contact: null,
  },
};

/** Takes what the page sends the way the server does: only if it reads it. */
function server(first: StudentLedger): {
  books: { now: StudentLedger; sent: SaveStudentLedgerInput[] };
  onWrite: Answer;
} {
  const books = { now: first, sent: [] as SaveStudentLedgerInput[] };
  const onWrite: Answer = (_path, input) => {
    const values = saveStudentLedgerInputSchema.parse(input);
    books.sent.push(values);
    books.now = {
      ...books.now,
      charges: [...books.now.charges, ...values.charges.put],
      version: `v${books.sent.length}`,
    };
    return { data: books.now };
  };
  return { books, onWrite };
}
function known(patch: Partial<StudentLedger> = {}): StudentLedger {
  const ledger = studentLedger(OPEN, patch);
  ledger.details.payer = PAYER;
  ledger.details.soldBooks = [SOLD];
  return ledger;
}
/** Nobody pays for this student yet, and there is no enrollment. */
const stranger = (): StudentLedger => studentLedger([], { enrollments: [] });

const kind = (name: string): Promise<void> =>
  settle(() =>
    [...panel().querySelectorAll("button")].find((item) => said(item) === name)!.click(),
  );
async function book(name: string): Promise<void> {
  await settle(() => write("aside input[name=ledger-book]", name));
  await settle(() =>
    [...document.querySelectorAll<HTMLElement>("[role=option]")]
      .find((item) => said(item).includes(name))!
      .click(),
  );
}
async function send(sent: SaveStudentLedgerInput[]): Promise<SaveStudentLedgerInput> {
  const before = sent.length;
  assert.equal(submit().disabled, false, said(panel()));
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length > before);
  return sent.at(-1)!;
}

void test("a loose charge in installments has a name, and is saved as one sale", async () => {
  const { books, onWrite } = server(known());
  await openPage(() => books.now, { answers, onWrite });
  await settle(() => press("Lançar cobrança"));
  await kind("Outra");
  await fill("Valor", "9000");
  assert.match(said(panel()), /Escreva o que está sendo cobrado/u);
  assert.equal(submit().disabled, true);
  await fill("Descrição", "Curso de férias");
  await fill("Vencimento", "20/01/2027");
  await fill("Em quantas vezes", "3");
  assert.match(said(rowOf("20/03/2027")), /Curso de férias.*90,00/u);
  const { charges, sales, payerId } = await send(books.sent);
  assert.deepEqual(
    charges.put.map(({ kind: of, description, due, cents }) => [of, description, due, cents]),
    ["2027-01-20", "2027-02-20", "2027-03-20"].map((due) => [
      "OTHER",
      "Curso de férias",
      due,
      9000,
    ]),
  );
  assert.deepEqual(sales, [{ chargeIds: charges.put.map(({ id }) => id) }]);
  assert.equal(payerId, undefined);
});

void test("the second button saves too, and is ready for another charge", async () => {
  const { books, onWrite } = server(known());
  await openPage(() => books.now, { answers, onWrite });
  await settle(() => press("Lançar cobrança"));
  await kind("Outra");
  await fill("Descrição", "Prova");
  await fill("Valor", "5000");
  await settle(() => press("Lançar e continuar com outra"));
  await waitFor("the save", () => books.sent.length === 1);
  await waitFor("an empty form", () => fieldOf("Valor").value === "");
  assert.doesNotMatch(said(panel()), /só dá para consultar/u);
});

void test("a book with part of a scholarship charges what is left and says why", async () => {
  const { books, onWrite } = server(known());
  await openPage(() => books.now, { answers, onWrite, search: "?material=1" });
  await waitFor("the price", () => fieldOf("Preço do livro").value.includes("300,00"));
  // The book goes along with the next tuition.
  assert.equal(fieldOf("Vencimento").value, "11/01/2027");
  await settle(() => press("Aplicar bolsa"));
  assert.match(said(panel()), /Informe a bolsa/u);
  await fill("Bolsa (%)", "25");
  assert.match(said(panel()), /Ficam R\$ 225,00 a cobrar/u);
  assert.equal(submit().disabled, true);
  await fill("Motivo da bolsa", "Irmãos na escola");
  await fill("Em quantas vezes", "2");
  const { books: sold, charges } = await send(books.sent);
  assert.deepEqual(
    charges.put.map(({ cents }) => cents),
    [11_250, 11_250],
  );
  assert.deepEqual(sold, [
    {
      stageIds: [BOOK],
      chargeIds: charges.put.map(({ id }) => id),
      seenPriceCents: 30_000,
      scholarshipPct: 25,
      scholarshipAgreement: "Irmãos na escola",
      priceCents: 30_000,
    },
  ]);
});

void test("with no book to suggest, the link opens the sale without one and any book can be chosen", async () => {
  const { books, onWrite } = server(known());
  const nothing = { groups: [], planned: [], soldStageIds: [OWNED], suggestedStageId: null };
  await openPage(() => books.now, {
    answers: { ...answers, "finance.studentBooks": nothing },
    onWrite,
    search: "?material=1",
  });
  await waitFor("the sale", () => said(panel()).includes("Preço do livro"));
  assert.equal(fieldOf("Qual livro").value, "");
  assert.equal(submit().disabled, true);
  await book("Livro 2");
  await waitFor("the price", () => fieldOf("Preço do livro").value.includes("300,00"));
  const { books: sold } = await send(books.sent);
  assert.deepEqual(
    sold?.map(({ stageIds }) => stageIds),
    [[BOOK]],
  );
});

void test("a free book belongs to the enrollment and leaves no charge", async () => {
  const { books, onWrite } = server(known());
  await openPage(() => books.now, { answers, onWrite, search: "?material=1" });
  await waitFor("the price", () => fieldOf("Preço do livro").value.includes("300,00"));
  await fill("Preço do livro", "0");
  await fill("Por que o livro sai sem cobrança?", "Presente da escola");
  const { books: sold, charges } = await send(books.sent);
  assert.deepEqual(charges.put, []);
  assert.equal(sold?.[0]?.enrollmentId, ENROLLMENT);
  assert.equal(sold[0].scholarshipAgreement, "Presente da escola");
});

void test("the installment with the odd cents is said, and saved as shown", async () => {
  const { books, onWrite } = server(known());
  // Selling asks for a book even with an older one still owed.
  const owed = {
    ...books.now.charges[0]!,
    id: chargeId(46),
    kind: "MATERIAL" as const,
    description: "Livro 1",
  };
  books.now = { ...books.now, charges: [...books.now.charges, owed] };
  await openPage(() => books.now, { answers, onWrite, search: "?material=vender" });
  await waitFor("the field", () => said(panel()).includes("Preço do livro"));
  await waitFor("the price", () => fieldOf("Preço do livro").value.includes("300,00"));
  await fill("Preço do livro", "10001");
  await fill("Em quantas vezes", "3");
  assert.match(said(panel()), /2 × R\$ 33,33 \+ R\$ 33,35: total de R\$ 100,01/u);
  const { charges, text } = await send(books.sent);
  assert.deepEqual(
    charges.put.map(({ cents }) => cents),
    [3333, 3333, 3335],
  );
  assert.match(said({ textContent: text } as Element), /2 × R\$ 33,33 \+ R\$ 33,35/u);
});

void test("a book sold from an enrollment goes to it, and can still go to another", async () => {
  const ledger = known();
  const [current] = ledger.enrollments;
  const later = { start: "2027-08-11", end: "2028-07-10" };
  const next = { ...current!, ...later, id: chargeId(71), contractId: chargeId(72) };
  const { books, onWrite } = server({ ...ledger, enrollments: [current!, next] });
  await openPage(() => books.now, {
    answers,
    onWrite,
    search: `?material=vender&matricula=${next.contractId}`,
  });
  await waitFor("the price", () => fieldOf("Preço do livro").value.includes("300,00"));
  assert.match(said(panel()), /2027\.2 e 2028\.1, 11\/08\/2027/u);
  const { charges } = await send(books.sent);
  assert.equal(charges.put[0]!.enrollmentId, next.id);
});

void test("the book the list named is the one that opens, over what this page would suggest", async () => {
  const [first, second] = [chargeId(81), chargeId(82)];
  const track = { name: "Connect" };
  await openPage(() => known(), {
    answers: {
      ...answers,
      "finance.contractMaterialOptions": [
        { id: first, name: "Connect 1", internalCode: "C1", track },
        { id: second, name: "Connect 2", internalCode: "C2", track },
      ],
      "finance.studentBooks": {
        groups: [],
        planned: [],
        soldStageIds: [],
        suggestedStageId: first,
      },
    },
    search: `?material=vender&livro=${second}`,
  });
  await waitFor("the field", () => said(panel()).includes("Preço do livro"));
  const shown = [...panel().querySelectorAll("input")].map(({ value }) => value).join("|");
  assert.match(`${shown}${said(panel())}`, /Connect 2/u);
  assert.doesNotMatch(`${shown}${said(panel())}`, /Connect 1/u);
});

void test("what may change the decision is said beside the button", async () => {
  await openPage(() => sponsored([OPEN[2]!]), { answers });
  await settle(() => press("Lançar cobrança"));
  await kind("Mensalidade");
  assert.match(said(panel().querySelector("footer")), /tem bolsa integral/u);
});

/** Agreed with all of it paid by the school. */
const sponsored = (charges: Charge[] = []): StudentLedger => {
  const ledger = studentLedger(charges);
  const agreement = {
    payer: PAYER,
    signedOn: null,
    signatureVersion: 0,
    signedPlan: null,
    scholarshipPct: 100,
    scholarshipAgreement: null,
  };
  return {
    ...ledger,
    enrollments: [{ ...ledger.enrollments[0]!, monthly: null }],
    details: { ...ledger.details, contracts: { [ENROLLMENT]: agreement } },
  };
};
const NO_TUITION = /Bolsa integral, sem mensalidade/u;
void test("a full scholarship says how much tuition agreed apart is still owed", async () => {
  await openPage(() =>
    sponsored([
      paid(1, { due: "2026-10-26" }),
      OPEN[1]!,
      OPEN[2]!,
      { ...tuition(4, { due: "2027-03-10" }), canceled: true },
      tuition(5, { due: "2027-03-10", kind: "MATERIAL", description: "Livro 2" }),
    ]),
  );
  assert.match(
    said(panel()),
    /Bolsa integral\. Continuam a pagar 2 mensalidades combinadas à parte, R\$ 450,00\./u,
  );
  assert.match(said(panel()), /3 mensalidades\s*R\$ 750,00/u);
  assert.doesNotMatch(said(panel()), /Bolsa integral\s*R\$/u);
  assert.doesNotMatch(said(panel()), NO_TUITION);
});

for (const [name, charges, says] of [
  ["the first tuition", [], NO_TUITION],
  [
    "another tuition, with one already charged,",
    [OPEN[2]!],
    /Continua a pagar 1 mensalidade combinada à parte, R\$ 225,00\./u,
  ],
] as [string, Charge[], RegExp][])
  void test(`${name} over a full scholarship is warned about, not blocked`, async () => {
    await openPage(() => sponsored(charges), { answers });
    assert.match(said(panel()), says);
    await settle(() => press("Lançar cobrança"));
    assert.doesNotMatch(said(panel()), /bolsa integral/u);
    await kind("Mensalidade");
    assert.match(said(panel()), /tem bolsa integral/u);
    await fill("Valor", "10000");
    assert.equal(submit().disabled, false);
  });

void test("a tuition after the end says that the period goes along, before it is launched", async () => {
  const { books, onWrite } = server(studentLedger());
  // The suggestion follows the due date, so past the end the enrollment is chosen by hand.
  keepTyped(
    { owner: STUDENT, key: ADD_KEY },
    { seen: null, value: { choice: ENROLLMENT }, inMemory: true },
  );
  await openPage(() => books.now, { answers, onWrite });
  await settle(() => press("Lançar cobrança"));
  await kind("Mensalidade");
  await fill("Valor", "5000");
  assert.doesNotMatch(said(panel()), /O fim da matrícula passa/u);
  await fill("Vencimento", "10/10/2027");
  assert.match(said(panel()), /O fim da matrícula passa de 10\/08\/2027 para 10\/10\/2027/u);
  assert.equal(submit().disabled, false);
  // A book does not take the period along.
  await kind("Outra");
  assert.doesNotMatch(said(panel()), /O fim da matrícula passa/u);
  await kind("Mensalidade");
  const { enrollments } = await send(books.sent);
  assert.deepEqual(
    enrollments.put.map(({ end }) => end),
    ["2027-10-10"],
  );
});

void test("a book the student already has is said, and can be sold all the same", async () => {
  const { books, onWrite } = server(known());
  await openPage(() => books.now, { answers, onWrite });
  await settle(() => press("Lançar cobrança"));
  await book("Livro 1");
  assert.match(said(panel()), /já tem este livro, lançado em 10\/08\/2026/u);
  assert.equal(said(submit()), "Vender mesmo assim");
  const { books: sold } = await send(books.sent);
  assert.deepEqual(sold?.[0]?.soldBeforeIds, [SOLD.orderId]);
});

void test("without an enrollment, whoever pays is put on record with the charge", async () => {
  const { books, onWrite } = server(stranger());
  await openPage(() => books.now, { answers, onWrite });
  await settle(() => press("Lançar uma cobrança só"));
  await kind("Outra");
  await fill("Descrição", "Aula de reforço");
  await fill("Valor", "8000");
  assert.match(said(panel()), /Escolha quem paga/u);
  await settle(() => press("Cadastrar novo pagador"));
  assert.equal(fieldOf("Nome de quem paga").value, "Tia Inventada");
  await fill("Telefone", "");
  assert.equal(submit().disabled, true);
  await fill("Telefone", "82999991111");
  const { newPayer, payerId, charges } = await send(books.sent);
  assert.equal(payerId, undefined);
  assert.deepEqual(
    [newPayer?.name, newPayer?.documentType, newPayer?.documentNumber, newPayer?.phone],
    ["Tia Inventada", "CPF", "529.982.247-25", "82999991111"],
  );
  assert.equal(charges.put[0]?.enrollmentId, null);
});

void test("somebody on record with the same document is offered, or confirmed to be another", async () => {
  const { books, onWrite } = server(stranger());
  await openPage(() => books.now, {
    answers: { ...answers, "finance.payersWithDocument": [PAYER] },
    onWrite,
  });
  await settle(() => press("Lançar uma cobrança só"));
  await fill("Valor", "8000");
  await settle(() => press("Cadastrar novo pagador"));
  await waitFor("who has it", () => said(panel()).includes("Responsável Inventado já está"));
  await settle(() => press("É outra pessoa"));
  const { payerIsAnother } = await send(books.sent);
  assert.equal(payerIsAnother, true);
});

void test("a charge that was already paid is read by the terms, and says what stays open", async () => {
  const { books, onWrite } = server(known());
  await openPage(() => books.now, { answers, onWrite });
  await settle(() => press("Lançar cobrança"));
  await kind("Outra");
  await fill("Descrição", "Prova");
  await fill("Valor", "9000");
  await fill("Vencimento", "20/01/2027");
  await check("Já foi paga");
  // The money came at most today, even for a charge that is still ahead.
  assert.equal(fieldOf("Dia em que entrou").value, "26/12/2026");
  await fill("Recebido", "4000");
  assert.match(said(panel()), /Ficam R\$ 50,00 em aberto/u);
  const { charges } = await send(books.sent);
  const [charge] = charges.put;
  assert.deepEqual(
    charge?.receipts.map(({ on, cents }) => [on, cents]),
    [["2026-12-26", 4000]],
  );
  assert.ok(charge?.settled);
});

void test("a refusal is said in the panel, and the new price is read again", async () => {
  const asked: string[] = [];
  await openPage(() => known(), {
    answers,
    search: "?material=1",
    onWrite: (path) => {
      asked.push(path);
      return { refused: "O preço registrado mudou.", code: "CONFLICT" };
    },
  });
  await waitFor("the price", () => fieldOf("Preço do livro").value.includes("300,00"));
  answers["finance.readMaterialPrice"] = {
    child: { cashCents: 20_000, version: "2" },
    adult: { cashCents: 35_000, version: "2" },
    cardFeeRates: {},
  };
  await settle(() => submit().click());
  await waitFor("the reason", () => said(panel()).includes("O preço registrado mudou."));
  await waitFor("the new price", () => fieldOf("Preço do livro").value.includes("350,00"));
  assert.equal(asked.length, 1);
});

for (const link of ["?material=vender", "?material=1"])
  void test(`one draft for every way into a new charge, from ${link}`, async () => {
    await openPage(() => known(), { answers, search: link });
    await waitFor("the panel", () => said(panel()).includes("Preço do livro"));
    await kind("Outra");
    await fill("Valor", "2500");
    await fill("Descrição", "Oficina inventada");
    await fill("Em quantas vezes", "3");
    await settle(() => press("Fechar"));
    await settle(() => press("Lançar cobrança"));
    assert.match(said(panel()), /Ficou guardado/u);
    assert.deepEqual(
      ["Descrição", "Em quantas vezes"].map((label) => fieldOf(label).value),
      ["Oficina inventada", "3"],
    );
  });

void test("a link to a book shows the draft of something else, and the book once it is dropped", async () => {
  keepTyped(
    { owner: STUDENT, key: ADD_KEY },
    {
      seen: null,
      value: { kind: "OTHER", description: "Oficina inventada", cents: 2500 },
      inMemory: true,
    },
  );
  await openPage(() => known(), { answers, search: "?material=vender" });
  await waitFor("the draft", () => said(panel()).includes("Ficou guardado"));
  assert.equal(fieldOf("Descrição").value, "Oficina inventada");
  await kind("Descartar");
  assert.ok(fieldOf("Preço do livro"));
  assert.doesNotMatch(said(panel()), /Descrição/u);
});

const kindOf = (name: string): Promise<void> =>
  settle(() => {
    const options = panel().querySelectorAll<HTMLElement>("button, [role=radio]");
    const option = [...options].find((item) => said(item) === name);
    assert.ok(option, name);
    option.click();
  });

void test("a tuition starts with what was agreed, and says how much it is on time", async () => {
  await openPage(() => studentLedger(), { answers });
  await settle(() => press("Lançar cobrança"));
  await kindOf("Mensalidade");
  assert.match(fieldOf("Valor").value, /250,00/u);
  assert.match(said(panel()), /Combinado na matrícula\. Em dia, fica R\$ 225,00\./u);
  assert.equal(submit().disabled, false);
  await fill("Valor", "30000");
  assert.doesNotMatch(said(panel()), /Combinado na matrícula/u);
  assert.match(said(panel()), /Em dia, fica R\$ 275,00\./u);
  await kindOf("Taxa de matrícula");
  await kindOf("Mensalidade");
  assert.match(fieldOf("Valor").value, /300,00/u);
});

void test("no kind of charge opens with an error, and an erased amount stays erased", async () => {
  await openPage(() => studentLedger(), { answers });
  await settle(() => press("Lançar cobrança"));
  for (const kind of ["Livro", "Taxa de matrícula", "Mensalidade", "Outra"]) {
    await kindOf(kind);
    assert.equal(
      panel().querySelector("[role=alert], [aria-invalid=true]")?.outerHTML,
      undefined,
      kind,
    );
  }
  assert.equal(fieldOf("Valor").value, "");
  await kindOf("Mensalidade");
  await fill("Valor", "");
  await leave("Valor");
  assert.equal(fieldOf("Valor").value, "");
  assert.equal(panel().querySelector("[role=alert], [aria-invalid=true]")?.outerHTML, undefined);
  assert.equal(submit().disabled, true);
});

void test("an amount below the discount is only refused once its field is left", async () => {
  await openPage(() => studentLedger(), { answers });
  await settle(() => press("Lançar cobrança"));
  await kindOf("Mensalidade");
  await settle(() => fieldOf("Valor").focus());
  for (const typed of ["1", "25", "1000"]) {
    await fill("Valor", typed);
    assert.equal(panel().querySelector("[role=alert]")?.outerHTML, undefined, typed);
    assert.equal(submit().disabled, true);
  }
  await leave("Valor");
  assert.match(
    said(panel()),
    /O desconto em dia desta matrícula é de R\$ 25,00, maior que o valor de R\$ 10,00/u,
  );
  await fill("Valor", "20000");
  assert.equal(panel().querySelector("[role=alert]")?.outerHTML, undefined);
  assert.equal(submit().disabled, false);
});
