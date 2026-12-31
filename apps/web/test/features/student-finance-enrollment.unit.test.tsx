import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import type { Charge } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import type { NextClass, Study } from "../../src/features/continuity/continuity-model.js";
import { press, settle, type as write, waitFor, type Wire } from "../support/trpc-dom.js";
import {
  closePage,
  fieldOf,
  fill,
  fillIn,
  openPage,
  panel,
  rowOf,
  said,
  submit,
  visited,
} from "../support/student-finance-page.js";
import {
  OPEN,
  STUDENT,
  TODAY,
  chargeId,
  studentLedger,
  tuition,
} from "../support/student-ledger.js";

// After the DOM is there: the components look for it as they load.
const { toastManager } = await import("@lazuli/ui");
const { offeredIn } = await import("../../src/features/students/finance/going.js");
const { savingOf } = await import("../../src/features/students/finance/sheet-save.js");
const { initialSheet } = await import("../../src/features/students/finance/sheet-initial.js");
const sheetState = await import("../../src/features/students/finance/sheet-state.js");
afterEach(closePage);

const uuid = (tail: number): string => `00000000-0000-4000-8000-00000000${tail}`;
const [FIRST, SECOND, PROGRESS, ROOM, PLAN] = [3001, 3002, 3003, 3004, 3005].map((tail) =>
  uuid(tail),
) as [string, string, string, string, string];
const stage = (id: string, name: string): object => ({
  id,
  name,
  internalCode: name.slice(-1),
  sequence: 1,
  trackId: uuid(3100),
  track: { name: "Trilha inventada", ageGroup: "ADULT", productLine: null },
});
const price = (cashCents: number): object => ({ cashCents, version: "1" });
const BOOKS: Record<string, Wire> = {
  "finance.contractMaterialOptions": [stage(FIRST, "Livro 1"), stage(SECOND, "Livro 2")],
  "finance.readMaterialPrice": {
    child: price(20_000),
    adult: price(30_000),
    cardFeeRates: {},
  },
  "finance.studentBooks": {
    groups: [],
    planned: [],
    soldStageIds: [FIRST],
    suggestedStageId: SECOND,
  },
};
const week = [{ weekday: "TUESDAY", startTime: "19:00", endTime: "20:30" }];
const traits = { scheduleType: "GROUP", format: "IN_PERSON", teacherId: null, slots: week };
const room = (key: string, patch: object): object => ({
  ...traits,
  key,
  classId: key,
  previousClassId: null,
  planId: null,
  name: "Turma do 2",
  stageId: SECOND,
  stage: "Livro 2",
  teacher: "Professora Inventada",
  semesterId: uuid(3200),
  semester: "2027.1",
  semesterStart: "2027-02-22",
  semesterEnd: "2027-08-08",
  opensOn: "2027-02-22",
  capacity: 8,
  taken: 5,
  full: false,
  ...patch,
});
const GOING: Wire = {
  student: { id: uuid(3300), fullName: "Aluna Inventada" },
  today: TODAY,
  studies: [
    {
      progressId: PROGRESS,
      enrollmentId: uuid(3301),
      origin: {
        ...traits,
        classId: uuid(3302),
        semesterStart: "2026-09-06",
        stageId: FIRST,
        nextStageId: SECOND,
      },
      className: "Turma do 1",
      semesterId: uuid(3201),
      semester: "2026.2",
      semesterEnd: "2027-02-21",
      teacher: "",
      stage: { id: FIRST, name: "Livro 1" },
      nextStage: { id: SECOND, name: "Livro 2" },
      decision: "APPROVED",
      academics: {
        gradeAverage: 8.1,
        gradesIncomplete: false,
        grades: "SUFFICIENT",
        attendance: 0.92,
        attendanceFlagged: false,
      },
      signals: ["Saúde baixa"],
      proposal: null,
      move: null,
    },
  ],
  entry: null,
  classes: [
    room(ROOM, {}),
    room(PLAN, { classId: null, planId: PLAN, name: "Turma planejada", slots: [] }),
  ],
  ownedStageIds: [FIRST],
  finance: null,
};
const PAYER = { id: uuid(3400), name: "Responsável Inventado" };
function withPayer(charges = OPEN): StudentLedger {
  const ledger = studentLedger(charges);
  ledger.details.payer = PAYER;
  return ledger;
}
/** Over before the class of the next semester, which the renewal then begins in. */
function endingBefore(): StudentLedger {
  const ledger = withPayer();
  ledger.enrollments[0]!.end = "2027-03-09";
  return ledger;
}
const sheet = (): HTMLElement => document.querySelector<HTMLElement>("[role=dialog]")!;
const turn = (label: string): Promise<void> =>
  settle(() => {
    const line = [...sheet().querySelectorAll("label")].find((item) =>
      said(item).startsWith(label),
    );
    assert.ok(line, `part ${label}`);
    line.querySelector<HTMLElement>("[role=switch]")!.click();
  });

void test("a catalog book brings its price, and splits it in installments", async () => {
  await openPage(() => withPayer(), { answers: BOOKS });
  await settle(() => press("Lançar cobrança"));
  await settle(() => write("aside input[name=ledger-book]", "Livro 2"));
  assert.match(said(panel()), /Escolha|Fora do catálogo/u);
  await settle(() =>
    [...document.querySelectorAll<HTMLElement>("[role=option]")]
      .find((item) => said(item).includes("Livro 2"))!
      .click(),
  );
  assert.match(fieldOf("Preço do livro").value.replaceAll("\u00A0", " "), /300,00/u);
  await fill("Vencimento", "20/01/2027");
  await fill("Em quantas vezes", "3");
  assert.match(said(panel()), /3 × R\$ 100,00: total de R\$ 300,00, até 20\/03\/2027/u);
  assert.match(said(rowOf("20/03/2027")), /Livro Livro 2.*100,00/u);
});

void test("a free book asks why and adds no charge", async () => {
  await openPage(() => withPayer([]), { answers: BOOKS, search: "?material=1" });
  await waitFor("the form", () => said(panel()).includes("Preço do livro"));
  await waitFor("the price", () => fieldOf("Preço do livro").value.includes("300,00"));
  await fill("Preço do livro", "0");
  assert.match(said(panel()), /Por que o livro sai sem cobrança/u);
  assert.doesNotMatch(said(document.querySelector("tbody")), /Livro 2/u);
});

void test("the link to the book opens the one still owed", async () => {
  const book = tuition(8, { due: "2026-12-01", kind: "MATERIAL", description: "Livro 1" });
  await openPage(() => withPayer([...OPEN, book]), { answers: BOOKS, search: "?material=1" });
  await waitFor("the book", () => said(panel()).includes("Livro 1"));
  assert.match(said(submit()), /Registrar/u);
});

void test("a link opens its charge, or the enrollment by its own id or by its contract", async () => {
  await openPage(() => withPayer(), { search: `?cobranca=${OPEN[1]!.id}` });
  await waitFor("the charge", () => said(panel()).includes("11/01/2027"));
  assert.match(said(submit()), /Registrar/u);
  await closePage();

  const [first] = studentLedger().enrollments;
  const older = { ...first!, id: chargeId(20), contractId: chargeId(21) };
  Object.assign(older, { start: "2025-08-10", end: "2026-08-09" });
  const both = (): StudentLedger => studentLedger(OPEN, { enrollments: [older, first!] });
  for (const id of [older.id, older.contractId]) {
    await openPage(both, { search: `?matricula=${id}` });
    await waitFor("the older one", () =>
      /10\/08\/2025/u.test(said(document.querySelector("aside"))),
    );
    await closePage();
  }
});

void test("a link to what is gone says so and leaves the page as it opens", async () => {
  const told = mock.method(toastManager, "add", () => "");
  await openPage(() => withPayer(), { search: `?cobranca=${chargeId(99)}` });
  await waitFor("the notice", () => told.mock.callCount() === 1);
  assert.equal(told.mock.calls[0]?.arguments[0]?.title, "Essa cobrança não existe mais");
  told.mock.restore();
  assert.match(said(document.querySelector("aside")), /Matrícula/u);
});

void test("a contract with a fee offers the one there is", async () => {
  const fee = tuition(9, { due: "2026-08-10", id: chargeId(9), kind: "ENROLLMENT_FEE" });
  await openPage(() => withPayer([...OPEN, fee]), { answers: BOOKS });
  await settle(() => press("Lançar cobrança"));
  await settle(() =>
    [...panel().querySelectorAll("button")]
      .find((item) => said(item) === "Taxa de matrícula")!
      .click(),
  );
  await fill("Valor", "10000");
  assert.match(said(panel()), /já tem taxa/u);
  assert.equal(submit().disabled, true);
  await settle(() => press("Abrir a taxa"));
  assert.match(said(panel()), /Taxa de matrícula/u);
});

void test("without a payer anywhere, a loose charge asks who pays", async () => {
  await openPage(() => studentLedger([], { enrollments: [] }), { answers: BOOKS });
  await settle(() => press("Lançar uma cobrança só"));
  await fill("Valor", "10000");
  assert.match(said(panel()), /Escolha quem paga/u);
  assert.equal(submit().disabled, true);
});

void test("a renewal suggests the class and offers the next book, off until asked", async () => {
  await openPage(endingBefore, { answers: { ...BOOKS, "continuity.read": GOING } });
  await settle(() => press("Nova matrícula"));
  await waitFor("the class", () => said(sheet()).includes("Aprovado"));
  assert.match(said(sheet()), /Livro 1 · Aprovado · média 8,1 · frequência 92%/u);
  assert.match(said(sheet()), /Saúde baixa/u);
  assert.match(said(sheet()), /Ter · 19:00–20:30.*3 vagas.*sugerida/u);
  const room = (): HTMLInputElement =>
    sheet().querySelector<HTMLInputElement>("input[name=ledger-class]")!;
  assert.equal(room().value, "Turma do 2");
  assert.doesNotMatch(said(sheet()), /300,00/u);
  await settle(() => press("Adicionar livro"));
  assert.doesNotMatch(said(sheet()), /Falta (o|escolher|dizer) /u);
  assert.match(said(sheet()), /300,00/u);
  await turn("Turma");
  assert.match(said(sheet()), /Turma.*fica pendente/u);
  // Closing after an answer keeps it; only a suggestion would be nothing to keep.
  assert.match(said(sheet()), /Fechar e guardar/u);
});

void test("the parts of a new enrollment can all be missing", async () => {
  await openPage(() => withPayer(), { answers: BOOKS });
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => said(sheet()).includes("Contrato"));
  await turn("Contrato");
  await settle(() => press("Adicionar livro"));
  assert.match(said(sheet()), /300,00/u);
  await settle(() => press("Excluir Livro Livro 2"));
  await settle(() => press("Adicionar taxa de matrícula"));
  assert.throws(() => press("Adicionar taxa de matrícula"), /No control named/u);
  assert.match(said(sheet()), /Falta o valor da taxa/u);
  await settle(() => press("Falta o valor"));
  assert.match(document.activeElement?.getAttribute("aria-label") ?? "", /^Valor.*Taxa/u);
  await settle(() => press("Excluir Taxa de matrícula"));
  const pending = said(sheet()).match(/fica pendente/gu) ?? [];
  assert.equal(pending.length, 2);
  assert.match(said(sheet()), /Total da matrícula/iu);
});

const title = (): string => said(sheet().querySelector("h2"));
const monthly = (): string =>
  sheet().querySelector<HTMLInputElement>("#mensalidade")!.value.replaceAll("\u00A0", " ");
void test("a new enrollment goes on from the last one, or starts empty, and each keeps what was typed", async () => {
  await openPage(() => withPayer(), { answers: { ...BOOKS, "continuity.read": GOING } });
  assert.throws(() => press("Renovar"), /No control named/u);
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => monthly() !== "");
  assert.equal(title(), "Nova matrícula");
  const before = monthly();
  assert.notEqual(before, "");
  await settle(() => write("#mensalidade", "31000"));
  await settle(() => press("Começar do zero"));
  await waitFor("the empty one", () => monthly() === "");
  assert.equal(title(), "Nova matrícula");
  await settle(() => press("Continuar da"));
  await waitFor("the first", () => monthly() === "R$ 310,00");
});

const OFFER: Wire = {
  tuitionCeilingCents: 30_000,
  maximumDiscountPct: 100,
  punctualityDiscountPct: 10,
  fixedLateFeeCents: 500,
  interestRatePctMonthly: 2,
  cancellationFeePct: 10,
};
const valueOf = (label: string): string => fieldOf(label, sheet()).value.replaceAll("\u00A0", " ");

void test("a new contract starts from the school's terms, and they follow the tuition", async () => {
  await openPage(() => withPayer(), {
    answers: { ...BOOKS, "finance.readContractOffer": OFFER },
  });
  await settle(() => press("Nova matrícula"));
  await settle(() => press("Começar do zero"));
  await waitFor("the terms", () => valueOf("Multa por atraso") === "R$ 5,00");
  assert.equal(valueOf("Juros por mês"), "R$ 6,00");
  assert.equal(valueOf("Desconto em dia"), "R$ 30,00");
  // Nobody typed anything, so there is no draft to keep.
  assert.doesNotMatch(said(sheet()), /Fechar e guardar/u);
  await fillIn(sheet(), { label: "Juros por mês", value: "700" });
  await settle(() => write("#mensalidade", "20000"));
  assert.equal(valueOf("Desconto em dia"), "R$ 20,00");
  assert.equal(valueOf("Juros por mês"), "R$ 7,00");
  assert.match(said(sheet()), /Fechar e guardar/u);
});

void test("the class of a renewal starts with the enrollment, and says when it cannot", async () => {
  await openPage(endingBefore, { answers: { ...BOOKS, "continuity.read": GOING } });
  await settle(() => press("Nova matrícula"));
  await waitFor("the class", () => said(sheet()).includes("Aprovado"));
  const since = (): HTMLInputElement =>
    sheet().querySelector<HTMLInputElement>("[aria-label='Na turma desde']")!;
  assert.equal(since().value, "10/03/2027");
  await fillIn(sheet(), { label: "Início", value: "10/04/2027" });
  assert.equal(since().value, "10/04/2027");
  // Over before the enrollment starts, it is no longer suggested, but can still be chosen.
  await fillIn(sheet(), { label: "Início", value: "10/08/2027" });
  assert.match(said(sheet()), /Turmafica pendente/u);
  assert.match(said(sheet()), /Não há turma de Livro 2 neste período/u);
  const search = sheet().querySelector<HTMLInputElement>("input[name=ledger-class]")!;
  assert.equal(search.value, "");
  await settle(() => write("input[name=ledger-class]", "invent"));
  await settle(() => document.querySelector<HTMLElement>("[role=option]")!.click());
  assert.match(said(sheet()), /recebe alunos de 22\/02\/2027 a 08\/08\/2027/u);
});

const inSheet = (label: RegExp): HTMLInputElement =>
  [...sheet().querySelectorAll<HTMLInputElement>("input")].findLast((item) =>
    label.test(item.getAttribute("aria-label") ?? item.placeholder),
  )!;
void test("several books and the fee are lines beside the installments", async () => {
  await openPage(() => withPayer(), { answers: BOOKS });
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => said(sheet()).includes("Contrato"));
  await settle(() => write("#mensalidade", "20000"));
  await settle(() => press("Adicionar livro"));
  await waitFor("the price", () => said(sheet()).includes("300,00"));
  // The next book came by itself once; the second one is asked for.
  await settle(() => press("Adicionar livro"));
  assert.match(said(sheet()), /Falta escolher o livro/u);
  const names = sheet().querySelectorAll<HTMLInputElement>("[data-line] [role=combobox]");
  assert.equal(names.length, 1);
  assert.equal(document.activeElement === names[0], true, document.activeElement?.outerHTML);
  await settle(() => {
    names[0]!.id = "second-book";
    write("#second-book", "Livro 1");
  });
  await settle(() =>
    [...document.querySelectorAll<HTMLElement>("[role=option]")]
      .find((item) => said(item).includes("Livro 1"))!
      .click(),
  );
  // Given for nothing, it asks why and leaves no charge.
  const price = inSheet(/^Valor.*Livro 1/u);
  await settle(() => {
    price.id = "second-price";
    write("#second-price", "0");
  });
  assert.match(said(sheet()), /Falta dizer por que Livro 1/u);
  await settle(() => {
    inSheet(/sem cobrança/u).id = "why";
    write("#why", "Bolsa integral");
  });
  assert.doesNotMatch(said(sheet()), /Falta (o|escolher|dizer) /u);
  assert.match(said(sheet()), /2 livrosR\$ 300,00/u);
});

void test("a free book is written without a charge, and the order by hand is kept", () => {
  const today = TODAY;
  const target = { mode: "new", enrollmentId: null } as const;
  let state = initialSheet(studentLedger(), { target, today });
  for (const [stageId, name] of [
    [SECOND, "Livro 2"],
    [FIRST, "Livro 1"],
  ] as const) {
    state = sheetState.addedExtra(state, "MATERIAL");
    const id = state.rows.at(-1)!.id;
    state = sheetState.withBook(state, { id, choice: { stageId, name }, price: 30_000 });
  }
  const [paidBook, freeBook] = sheetState.extrasIn(state.rows) as [Charge, Charge];
  state = sheetState.withPrice(state, { id: freeBook.id, cents: 0 });
  assert.equal(sheetState.unfinished(state, { ...state, rows: [] })?.id, freeBook.id);
  state = { ...state, gifts: { [freeBook.id]: " Bolsa integral " } };
  assert.equal(sheetState.unfinished(state, { ...state, rows: [] }), null);
  const written = savingOf(studentLedger(), { state, target }).next.charges.filter(
    ({ kind }) => kind === "MATERIAL",
  );
  assert.deepEqual(
    written.map(({ id }) => id),
    [paidBook.id],
  );
  assert.deepEqual(savingOf(studentLedger(), { state, target }).extras.books, [
    { stageIds: [SECOND], seenPriceCents: 30_000, chargeIds: [paidBook.id] },
    {
      stageIds: [FIRST],
      seenPriceCents: 30_000,
      chargeIds: [],
      enrollmentId: state.id,
      scholarshipAgreement: "Bolsa integral",
    },
  ]);
  const moved = sheetState.rearranged(state, { id: freeBook.id, to: 0 });
  assert.deepEqual(
    sheetState.extrasIn(moved.rows).map(({ id }) => id),
    [freeBook.id, paidBook.id],
  );
  assert.equal(sheetState.rearranged(state, { id: freeBook.id, to: 2 }), state);
  // An amount again, and it is a charge like the others.
  assert.deepEqual(sheetState.withPrice(state, { id: freeBook.id, cents: 100 }).gifts, {});
});

const opened = (): boolean => sheet().querySelector("form")!.dataset["paid"] === "true";
const mark = (): HTMLElement => sheet().querySelector<HTMLElement>("[aria-label^='Paga:']")!;
const tick = (): string | undefined => mark().closest("td")!.dataset["label"];

void test("the columns of what came in open only with something received", async () => {
  await openPage(() => withPayer(), { answers: BOOKS });
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => said(sheet()).includes("Contrato"));
  assert.equal(opened(), false);
  await settle(() => write("#mensalidade", "20000"));
  await settle(() => mark().click());
  assert.equal(opened(), true);
  assert.match(inSheet(/^Entrou em/u).value, /\d\d\/\d\d\/\d{4}/u);
  assert.equal(tick(), "Paga");
  await settle(() => write(`[id="${inSheet(/^Recebido:/u).id}"]`, "10000"));
  assert.equal(tick(), "Parcial");
  await settle(() => mark().click());
  assert.equal(opened(), false);
});

void test("the classes of the period come first and only they are suggested", () => {
  const { studies, classes } = GOING as { studies: [Study]; classes: [NextClass] };
  const [[study], [spring]] = [studies, classes];
  const over = { ...spring, key: "over", semesterStart: "2026-08-01", semesterEnd: "2026-12-20" };
  const other = { ...spring, key: "other", stageId: uuid(3999) };
  const period = { start: "2027-03-10", end: "2027-08-10" };
  const scope = { kind: "ADVANCE", classes: [over, other, spring] } as const;
  const offered = offeredIn(study, { period, ...scope });
  assert.equal(offered.suggested?.key, spring.key);
  assert.deepEqual(
    offered.classes.map(({ key }) => key),
    [spring.key, "other", "over"],
  );
  const later = offeredIn(study, {
    period: { start: "2028-01-10", end: "2028-06-10" },
    ...scope,
  });
  assert.equal(later.suggested, null);
  assert.equal(later.classes.length, 3);
});

void test("a new enrollment asked for from the list goes back to it, and keeps what was typed", async () => {
  const list = "/contratos?situacao=EM_DIA";
  const back = `voltar=${encodeURIComponent(list)}`;
  const { typedDraft } = await import("../../src/lib/typed-drafts.js");
  const kept = (): boolean => typedDraft(STUDENT, "sheet:new:") !== null;
  await openPage(() => withPayer(), { answers: BOOKS, search: `?novaMatricula=1&${back}` });
  await waitFor("the sheet", () => said(sheet()).includes("Contrato"));
  // The panel under the sheet has its own.
  await settle(() => sheet().querySelector<HTMLElement>("[aria-label=Fechar]")!.click());
  assert.deepEqual(visited, [list]);
  assert.equal(kept(), false);
  await closePage();
  await openPage(() => withPayer(), { answers: BOOKS, search: `?novaMatricula=1&${back}` });
  await waitFor("the sheet", () => said(sheet()).includes("Contrato"));
  await turn("Contrato");
  await settle(() => press("Fechar e guardar"));
  assert.deepEqual(visited, [list]);
  assert.equal(kept(), true);
  await closePage();
  // Whoever was registered with an enrollment has none to add.
  await openPage(() => withPayer(), { search: `?novaMatricula=cadastro&${back}` });
  assert.equal(document.querySelector("[role=dialog]"), null);
});
