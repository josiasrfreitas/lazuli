import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Charge } from "@lazuli/domain/student-ledger";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { press, settle, type as write, waitFor, type Wire } from "../support/trpc-dom.js";
import {
  check,
  closePage,
  fieldOf,
  fill,
  fillIn,
  leave,
  openCharge,
  openPage,
  panel,
  rowOf,
  said,
  submit,
} from "../support/student-finance-page.js";
import { chargeId, paid, studentLedger, tuition } from "../support/student-ledger.js";

afterEach(closePage);

const page = (): string => said(document.body);
const filterBy = (name: string): Promise<void> =>
  settle(() =>
    [...document.querySelectorAll<HTMLElement>("[data-slot=segmented-control-item]")]
      .find((item) => said(item) === name)!
      .click(),
  );
const groupBox = (): HTMLElement =>
  document.querySelector<HTMLElement>("tr[data-group] [role=checkbox]")!;
const header = (): string => said(document.querySelector("header"));
const pickGroup = (): Promise<void> => settle(() => groupBox().click());
const kind = (name: string): Promise<void> =>
  settle(() => [...panel().querySelectorAll("button")].find((row) => said(row) === name)!.click());

void test("the box of an enrollment picks only what the filter shows, folded or not", async () => {
  await openPage(() => studentLedger());
  await filterBy("Vencidas");
  await pickGroup();
  assert.match(said(panel()), /^1 cobrança/u);
  assert.match(page(), /0 de 3 pagas/u);
  await pickGroup();
  await settle(() => press("Recolher Matrícula 2026.2"));
  await waitFor("the fold", () => rowOf("26/11/2026") === undefined);
  await pickGroup();
  assert.match(said(panel()), /^1 cobrança/u);
});

void test("the box is off when the filter shows nothing of the enrollment", async () => {
  await openPage(() => studentLedger());
  await filterBy("Livros");
  assert.equal(groupBox().dataset["disabled"], "");
  await pickGroup();
  assert.doesNotMatch(page(), /Limpar seleção/u);
});

void test("what another filter hides is no longer picked", async () => {
  const sent: SaveStudentLedgerInput[] = [];
  await openPage(() => studentLedger(), {
    onWrite: (_path, input) => {
      sent.push(input as SaveStudentLedgerInput);
      return { data: studentLedger() };
    },
  });
  await pickGroup();
  assert.match(said(panel()), /^3 cobranças/u);
  await filterBy("Vencidas");
  assert.match(said(panel()), /^1 cobrança/u);
  await filterBy("Tudo");
  assert.match(said(panel()), /^1 cobrança/u);
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length > 0);
  assert.deepEqual(
    sent[0]!.charges.put.map(({ id }) => id),
    [chargeId(1)],
  );
  await waitFor("the end of the save", () => !page().includes("Limpar seleção"));
  await pickGroup();
  await filterBy("Livros");
  assert.doesNotMatch(page(), /Limpar seleção/u);
});

const known = (charges?: Charge[]): StudentLedger => {
  const ledger = studentLedger(charges);
  ledger.details.payer = { id: chargeId(43), name: "Responsável Inventado" };
  return ledger;
};
async function loose(): Promise<void> {
  await openPage(() => known());
  await settle(() => press("Lançar cobrança"));
  await kind("Outra");
  await fill("Descrição", "Curso de férias");
}

void test("a number of times that cannot be charged is said beside it and not saved", async () => {
  await loose();
  await fill("Valor", "1000");
  for (const count of ["0", "", "99", "120"]) {
    await fill("Em quantas vezes", count);
    assert.match(said(panel()), /Use de 1 a 60 vezes/u, count);
    assert.equal(submit().disabled, true, count);
    assert.doesNotMatch(said(document.querySelector("tbody")), /Curso de férias/u);
  }
  assert.equal(fieldOf("Em quantas vezes").value, "120");
  await fill("Em quantas vezes", "2");
  assert.doesNotMatch(said(panel()), /Use de 1 a/u);
  assert.equal(submit().disabled, false);
});

void test("a number of times that is not whole is refused as it was typed", async () => {
  await loose();
  await fill("Valor", "1000");
  for (const count of ["1,2", "1.2", "-2"]) {
    await fill("Em quantas vezes", count);
    assert.equal(fieldOf("Em quantas vezes").value, count);
    assert.match(said(panel()), /Use um número inteiro, de 1 a 60/u, count);
    assert.equal(submit().disabled, true, count);
    assert.doesNotMatch(said(document.querySelector("tbody")), /Curso de férias/u);
  }
});

/** One key, as the browser says it before writing anything. */
const key = (field: HTMLInputElement, name: string): Promise<void> =>
  settle(() => {
    field.dispatchEvent(
      new field.ownerDocument.defaultView!.KeyboardEvent("keydown", {
        key: name,
        bubbles: true,
        cancelable: true,
      }),
    );
  });

void test("digits after a minus sign stay negative until they are erased", async () => {
  await loose();
  await settle(() => fieldOf("Valor").focus());
  await fill("Valor", "-");
  for (const digit of ["1", "0", "0"]) await key(fieldOf("Valor"), digit);
  assert.equal(fieldOf("Valor").value, "");
  assert.equal(fieldOf("Valor").placeholder, "-100");
  assert.equal(fieldOf("Valor").getAttribute("aria-invalid"), "true");
  assert.match(said(panel()), /O valor não pode ser negativo/u);
  assert.equal(submit().disabled, true);
  for (const _digit of "-100") await key(fieldOf("Valor"), "Backspace");
  assert.doesNotMatch(said(panel()), /não pode ser negativo/u);
  for (const digit of ["1", "0", "0"]) await key(fieldOf("Valor"), digit);
  assert.match(said(document.querySelector("tbody")), /R\$ 1,00/u);
  assert.equal(submit().disabled, false);
});

void test("coming back to a negative amount, typing replaces it", async () => {
  await loose();
  await fill("Valor", "-100");
  await settle(() => fieldOf("Descrição").focus());
  await settle(() => fieldOf("Valor").focus());
  await key(fieldOf("Valor"), "5");
  assert.equal(fieldOf("Valor").value.replace("\u00A0", " "), "R$ 0,05");
  assert.doesNotMatch(said(panel()), /não pode ser negativo/u);
});

void test("a negative amount over a suggested one is not saved as the suggestion", async () => {
  const sent: object[] = [];
  await openPage(() => known(), {
    onWrite: (_path, input) => {
      sent.push(input as object);
      return { data: known() };
    },
  });
  await settle(() => press("Lançar cobrança"));
  await kind("Outra");
  await fill("Descrição", "Curso de férias");
  await fill("Valor", "5000");
  await check("Já foi pag");
  await fill("Recebido", "-10");
  assert.equal(fieldOf("Recebido").value, "");
  assert.match(said(panel()), /O valor não pode ser negativo/u);
  await settle(() => submit().click());
  assert.equal(sent.length, 0);
  assert.equal(document.activeElement === fieldOf("Recebido"), true);
});

void test("a price that comes from the book takes the warning away", async () => {
  await openPage(() => known(), { answers: BOOKS });
  await settle(() => press("Lançar cobrança"));
  await settle(() => write("aside input[name=ledger-book]", "Livro 2"));
  await settle(() =>
    [...document.querySelectorAll<HTMLElement>("[role=option]")]
      .find((item) => said(item).includes("Livro 2"))!
      .click(),
  );
  await waitFor("the price", () => fieldOf("Preço do livro").value.includes("300,00"));
  await kind("Outra");
  await fill("Valor", "-100");
  assert.match(said(panel()), /não pode ser negativo/u);
  await kind("Livro");
  assert.match(fieldOf("Preço do livro").value, /300,00/u);
  assert.doesNotMatch(said(panel()), /não pode ser negativo/u);
  await kind("Outra");
  assert.doesNotMatch(said(panel()), /não pode ser negativo/u);
});

void test("a negative amount is not read as a positive one", async () => {
  await loose();
  for (const text of ["-123", "\u2212123", "R$ -123,00"]) {
    await fill("Valor", "5000");
    assert.equal(submit().disabled, false);
    await fill("Valor", text);
    assert.equal(fieldOf("Valor").value, "", text);
    assert.match(said(panel()), /O valor não pode ser negativo/u);
    assert.equal(submit().disabled, true);
  }
  await fill("Valor", "5000");
  assert.doesNotMatch(said(panel()), /não pode ser negativo/u);
});

void test("a discount that does not fit in the charge is named beside it, before saving", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027", "Mudar a cobrança");
  await settle(() => press("Mudar só nesta"));
  await fill("Desconto avulso", "30000");
  await leave("Desconto avulso");
  assert.match(said(panel()), /O desconto é de R\$ 300,00, maior que o valor de R\$ 250,00/u);
  assert.equal(submit().disabled, true);
  await fill("Desconto avulso", "24000");
  await leave("Desconto avulso");
  assert.match(said(panel()), /Os descontos somam R\$ 265,00, mais que o valor de R\$ 250,00/u);
  assert.equal(fieldOf("Desconto em dia").getAttribute("aria-invalid"), "true");
  assert.equal(submit().disabled, true);
  // All of it is a full discount, which is valid with the other terms as they are.
  await fill("Desconto avulso", "25000");
  await fill("Motivo do desconto", "Combinado com a família");
  assert.equal(submit().disabled, false, said(panel()));
});

void test("an amount below the agreed discount says so, with the terms in sight", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027", "Mudar a cobrança");
  await fill("Valor", "1000");
  assert.doesNotMatch(said(panel()), /maior que o valor/u);
  assert.equal(submit().disabled, true);
  await leave("Valor");
  assert.match(
    said(panel()),
    /O desconto em dia desta matrícula é de R\$ 25,00, maior que o valor de R\$ 10,00/u,
  );
  await fill("Desconto em dia", "100");
  await fill("Motivo", "Combinado com a família");
  assert.equal(submit().disabled, false, said(panel()));
});

void test("several charges cannot take an amount their discount does not fit in", async () => {
  await openPage(() => studentLedger());
  await pickGroup();
  await kind("Mudar valor");
  await fill("Novo valor de cada uma", "1000");
  await leave("Novo valor de cada uma");
  assert.match(
    said(panel()),
    /Mensalidade de 26\/11\/2026: O desconto em dia desta matrícula é de R\$ 25,00, maior que/u,
  );
  assert.equal(submit().disabled, true);
});

void test("nothing to come with something overdue is not all paid", async () => {
  const ahead = paid(5, { due: "2027-01-11" });
  await openPage(() => studentLedger([tuition(1, { due: "2026-11-26" }), ahead]));
  assert.match(header(), /PróximaNenhuma/u);
  await closePage();
  await openPage(() => studentLedger([ahead]));
  assert.match(header(), /PróximaTodas pagas/u);
});

void test("a long description keeps all of its words in the title", async () => {
  const description = "Curso de férias ".repeat(20).trim();
  await openPage(() => studentLedger([tuition(1, { due: "2027-01-11", description })]));
  assert.equal(
    rowOf("11/01/2027")!.querySelector("td:nth-child(2) [title]")!.getAttribute("title"),
    `Mensalidade ${description}`,
  );
});

const [FIRST, SECOND, SALE] = [chargeId(41), chargeId(42), chargeId(44)];
const stage = (id: string, name: string): object => ({
  id,
  name,
  internalCode: name.slice(-1),
  sequence: 1,
  trackId: chargeId(45),
  track: { name: "Trilha inventada", ageGroup: "ADULT", productLine: null },
});
const price = { cashCents: 30_000, version: "1" };
const BOOKS: Record<string, Wire> = {
  "finance.contractMaterialOptions": [stage(FIRST, "Livro 1"), stage(SECOND, "Livro 2")],
  "finance.readMaterialPrice": { child: price, adult: price, cardFeeRates: {} },
  "finance.studentBooks": {
    groups: [],
    planned: [],
    soldStageIds: [FIRST],
    suggestedStageId: null,
  },
};
const sheet = (): HTMLElement => document.querySelector<HTMLElement>("[role=dialog]")!;
const action = (): HTMLButtonElement =>
  sheet().querySelector<HTMLButtonElement>("button[type=submit]")!;
/** Another line of the sheet, with this book. */
async function addBook(name: string): Promise<void> {
  await settle(() => press("Adicionar livro"));
  const field = [...sheet().querySelectorAll<HTMLInputElement>("[data-line] [role=combobox]")].at(
    -1,
  )!;
  if (field.value === name) return;
  await settle(() => {
    field.id = "book-asked";
    write("#book-asked", name);
  });
  await settle(() =>
    [...document.querySelectorAll<HTMLElement>("[role=option]")]
      .find((item) => said(item).includes(name))!
      .click(),
  );
  field.id = "";
}

void test("a new enrollment confirms a book the student has, and takes each book once", async () => {
  const ledger = known();
  ledger.details.soldBooks = [{ stageId: FIRST, name: "Livro 1", orderId: SALE, on: "2026-08-10" }];
  const sent: SaveStudentLedgerInput[] = [];
  await openPage(() => ledger, {
    answers: BOOKS,
    onWrite: (_path, input) => {
      sent.push(input as SaveStudentLedgerInput);
      return { data: ledger };
    },
  });
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => said(sheet()).includes("Contrato"));
  await fillIn(sheet(), { label: "Mensalidade", value: "25000" });
  await addBook("Livro 1");
  assert.match(said(sheet()), /O aluno já tem o livro Livro 1\. Confirme na linha dele/u);
  assert.equal(action().disabled, true);
  await settle(() =>
    [...sheet().querySelectorAll("label")]
      .find((item) => /lançado em 10\/08\/2026.*Vender mesmo assim/u.test(said(item)))!
      .querySelector<HTMLElement>("[role=checkbox]")!
      .click(),
  );
  assert.equal(action().disabled, false, said(sheet()));
  await addBook("Livro 1");
  assert.match(said(sheet()), /O livro Livro 1 está em duas linhas\. Deixe só uma/u);
  assert.equal(action().disabled, true);
  await settle(() =>
    [...sheet().querySelectorAll<HTMLElement>("[aria-label^='Excluir Livro Livro 1']")]
      .at(-1)!
      .click(),
  );
  await settle(() => action().click());
  await waitFor("the save", () => sent.length > 0);
  assert.deepEqual(
    sent[0]!.books?.map(({ stageIds, soldBeforeIds }) => [stageIds, soldBeforeIds]),
    [[[FIRST], [SALE]]],
  );
});

void test("the installments of a new enrollment are a whole number", async () => {
  await openPage(() => known(), { answers: BOOKS });
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => said(sheet()).includes("Contrato"));
  await fillIn(sheet(), { label: "Mensalidade", value: "25000" });
  const before = sheet().querySelectorAll("[data-line]").length;
  await fillIn(sheet(), { label: "Parcelas", value: "1,2" });
  assert.equal(fieldOf("Parcelas", sheet()).value, "1,2");
  assert.match(said(sheet()), /Use um número inteiro, no máximo 60 parcelas/u);
  assert.equal(sheet().querySelectorAll("[data-line]").length, before);
  await settle(() => action().click());
  assert.equal(document.activeElement === fieldOf("Parcelas", sheet()), true);
});

void test("the share of an amount never lies over it", async () => {
  await openPage(() => known(), { answers: BOOKS });
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => said(sheet()).includes("Contrato"));
  await fillIn(sheet(), { label: "Mensalidade", value: "25000" });
  const interest = (): string => said(fieldOf("Juros por mês", sheet()).parentElement);
  await fillIn(sheet(), { label: "Juros por mês", value: "250" });
  assert.match(interest(), /1%/u);
  await fillIn(sheet(), { label: "Juros por mês", value: "999999999" });
  assert.doesNotMatch(interest(), /%/u);
  assert.match(said(sheet()), /juros por mês são altos demais para a mensalidade de R\$ 250,00/u);
  assert.equal(action().disabled, true);
});
