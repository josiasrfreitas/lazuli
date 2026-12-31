import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { LedgerEnrollment } from "@lazuli/domain/student-ledger";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { blur, press, settle, waitFor, type Answer } from "../support/trpc-dom.js";
import type { SheetTarget } from "../../src/features/students/finance/store.js";
import {
  closePage,
  fieldOf,
  fillIn,
  openPage,
  said,
  visited,
} from "../support/student-finance-page.js";
import { contractOf } from "../support/student-contract.js";
import { ENROLLMENT, TODAY, chargeId, studentLedger, tuition } from "../support/student-ledger.js";

// After the DOM is there: the components look for it as they load.
const { nextSheet, renewalOf } = await import("../../src/features/students/finance/sheet-start.js");
const { initialSheet } = await import("../../src/features/students/finance/sheet-initial.js");
const { enrollmentFrom, replan, tuitionIn } =
  await import("../../src/features/students/finance/sheet-state.js");
afterEach(closePage);

const WAITING = chargeId(70);
const LATER = chargeId(71);
const DUES = ["2026-08-10", "2026-09-10", "2026-10-10", "2026-11-10", "2026-12-10"];
type Patch = Partial<LedgerEnrollment>;
/** Published in a class of 2027.1 after a contract that ended with 2026.2. */
function published({
  old,
  waiting,
  more = [],
}: { old?: Patch; waiting?: Patch; more?: Patch[] } = {}): StudentLedger {
  const ledger = studentLedger(DUES.map((due, index) => tuition(index + 1, { due })));
  const [first] = ledger.enrollments;
  const none = { contractId: null, agreed: false, monthly: null, rules: [] };
  const stay = {
    id: WAITING,
    classId: chargeId(80),
    name: "Turma do 2",
    from: "2027-01-16",
    to: null,
  };
  const period = { start: "2027-01-16", end: "2027-06-19" };
  ledger.enrollments = [
    { ...first!, end: "2026-12-18", ...old },
    { ...first!, ...none, ...period, id: WAITING, classes: [stay], ...waiting },
    ...more.map((patch) => ({ ...first!, id: LATER, contractId: LATER, ...patch })),
  ];
  ledger.details.payer = { id: chargeId(90), name: "Responsável Inventado" };
  ledger.details.semesters = {
    [ENROLLMENT]: ["2026.2"],
    [WAITING]: ["2027.1"],
    [LATER]: ["2027.2"],
  };
  return ledger;
}
const COMBINE = { mode: "new", enrollmentId: WAITING, combine: true } as const;
const renew = (enrollmentId: string): SheetTarget => ({ mode: "renew", enrollmentId });
const opened = (ledger: StudentLedger, target: SheetTarget): ReturnType<typeof initialSheet> =>
  initialSheet(ledger, { target, today: TODAY });

void test("renewing goes to the next one when it is there without a contract", () => {
  assert.deepEqual(renewalOf(published(), ENROLLMENT), COMBINE);
  const cases: [string, StudentLedger][] = [
    ["one already ended", published({ waiting: { endedOn: "2027-01-20" } })],
    ["one with its contract", published({ waiting: { agreed: true, contractId: WAITING } })],
    [
      "one that goes on from another contract",
      published({ more: [{ start: "2026-12-19", end: "2027-01-10" }] }),
    ],
  ];
  for (const [name, ledger] of cases)
    assert.deepEqual(renewalOf(ledger, ENROLLMENT), renew(ENROLLMENT), name);
});

void test("a new enrollment opens on the day after the last one, with its installments in it", () => {
  const openedOn = (ledger: StudentLedger, target: SheetTarget): (string | undefined)[] => {
    const state = opened(ledger, target);
    return [enrollmentFrom(state).start, tuitionIn(state.rows)[0]?.due];
  };
  const blank: SheetTarget = { mode: "new", enrollmentId: null };
  const waiting = published();
  assert.deepEqual(nextSheet(waiting), renew(WAITING));
  // After the one that waits, whichever it goes on from.
  for (const target of [renew(WAITING), renew(ENROLLMENT), blank])
    assert.deepEqual(openedOn(waiting, target)[0], "2027-06-20");
  assert.equal(openedOn(waiting, renew(ENROLLMENT))[1], "2027-07-10");
  const alone = published();
  alone.enrollments = alone.enrollments.slice(0, 1);
  assert.deepEqual(openedOn(alone, renew(ENROLLMENT)), ["2026-12-19", "2027-01-10"]);
  // Already out on the day it was ended.
  const ended = published({ waiting: { endedOn: "2027-02-10" } });
  assert.deepEqual(openedOn(ended, renew(ENROLLMENT)), ["2027-02-10", "2027-02-10"]);
  // Long after the last one, a blank sheet begins with what is charged.
  const old = published({
    old: { start: "2024-02-10", end: "2024-06-10" },
    waiting: { start: "2024-07-20", end: "2024-12-18" },
  });
  const [start, first] = openedOn(old, blank);
  assert.equal(start, first);
  assert.ok(start! > TODAY);
  // One that began before is told by its first installment, as the sheet says.
  const past = replan(opened(alone, renew(ENROLLMENT)), { first: "2026-02-10", count: 3 });
  assert.deepEqual(
    [enrollmentFrom(past).start, enrollmentFrom(past).end],
    ["2026-02-10", "2026-04-10"],
  );
  const later = replan(opened(alone, renew(ENROLLMENT)), { first: "2027-02-10", count: 3 });
  assert.equal(enrollmentFrom(later).start, "2026-12-19");
});

void test("the contract that comes starts from the conditions of the one before", () => {
  const state = opened(published(), COMBINE);
  assert.deepEqual([state.id, state.known, state.monthly], [WAITING, true, 25_000]);
  assert.deepEqual(state.terms, { lateFee: 500, interest: 250, punctuality: 2500, discount: null });
  const { start, end, classes } = enrollmentFrom(state);
  assert.deepEqual([start, end, classes.length], ["2027-01-16", "2027-06-19", 1]);
  const dues = ["01", "02", "03", "04", "05", "06"].map((month) => `2027-${month}-10`);
  assert.deepEqual(
    tuitionIn(state.rows).map(({ due }) => due),
    dues,
  );
  // What was charged until January goes on in February.
  const late = published();
  late.charges.push(tuition(6, { due: "2027-01-10" }) as StudentLedger["charges"][number]);
  assert.deepEqual(
    tuitionIn(opened(late, COMBINE).rows).map(({ due }) => due),
    dues.slice(1),
  );
  const total = opened(published({ old: { byTotal: true } }), COMBINE);
  assert.deepEqual([total.byTotal, tuitionIn(total.rows).length], [true, 5]);
  const alone = published({ old: { agreed: false, contractId: null } });
  assert.equal(opened(alone, COMBINE).monthly, null);
  assert.equal(tuitionIn(opened(alone, COMBINE).rows)[0]?.due, "2027-01-16");
});

/** The contract before charged on until this month of 2027. */
function chargedUntil(month: number, old: Patch = {}): StudentLedger {
  const ledger = published({ old });
  const more = Array.from({ length: month }, (_item, index) =>
    tuition(DUES.length + index + 1, { due: `2027-0${index + 1}-10` }),
  );
  ledger.charges.push(...(more as StudentLedger["charges"]));
  return ledger;
}
const duesOf = (ledger: StudentLedger): string[] =>
  tuitionIn(opened(ledger, COMBINE).rows).map(({ due }) => due);
void test("no month that the contract before charged is suggested again", () => {
  assert.deepEqual(duesOf(chargedUntil(4)), ["2027-05-10", "2027-06-10"]);
  assert.deepEqual(duesOf(chargedUntil(5)), ["2027-06-10"]);
  for (const month of [6, 8]) {
    const state = opened(chargedUntil(month), COMBINE);
    const { chargedUntil: until, first, monthly } = state;
    assert.deepEqual(
      [tuitionIn(state.rows).length, until, first, monthly],
      [0, `2027-0${month}-10`, `2027-0${month + 1}-10`, 25_000],
    );
  }
});

void test("by the total, there are no more installments than months, each with its amount", () => {
  const ledger = published({ old: { byTotal: true } });
  // Twelve, from January to December, the first ones of another amount.
  ledger.charges = Array.from({ length: 12 }, (_item, index) =>
    tuition(index + 1, {
      due: `2026-${String(index + 1).padStart(2, "0")}-10`,
      cents: index < 2 ? 40_000 : 25_000,
    }),
  ) as StudentLedger["charges"];
  const state = opened(ledger, COMBINE);
  const rows = tuitionIn(state.rows);
  assert.deepEqual(
    rows.map(({ cents }) => cents),
    [40_000, 40_000, 25_000, 25_000, 25_000, 25_000],
  );
  assert.deepEqual([rows.at(-1)?.due, state.byTotal, state.monthly], ["2027-06-10", true, 30_000]);
});

const sheet = (): HTMLElement => document.querySelector<HTMLElement>("[role=dialog]")!;
const title = (): string => said(sheet()?.querySelector("h2"));
const valueOf = (label: string): string => fieldOf(label, sheet()).value.replaceAll("\u00A0", " ");

const buttonOf = (name: string): HTMLButtonElement =>
  [...sheet().querySelectorAll("button")].find((row) => said(row) === name)!;
const NOTE = "A matrícula 2027.1 vai até 19/06/2027 e está sem contrato.";
void test("Nova matrícula leads to the tuition of the one that waits, and it gets the contract", async () => {
  const sent: SaveStudentLedgerInput[] = [];
  const onWrite: Answer = (_path, input) => {
    sent.push(input as SaveStudentLedgerInput);
    return { data: published() };
  };
  await openPage(() => published(), { onWrite });
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => title() === "Nova matrícula");
  assert.equal(valueOf("Início"), "20/06/2027");
  assert.ok(said(sheet()).includes(NOTE));
  await settle(() => buttonOf("Combinar mensalidades").click());
  await waitFor("the other sheet", () => title() === "Mensalidades da 2027.1");
  assert.ok(!said(sheet()).includes(NOTE));
  assert.equal(valueOf("Multa por atraso"), "R$ 5,00");
  assert.equal(valueOf("Desconto em dia"), "R$ 25,00");
  assert.match(said(sheet()), /Turma do 2/u);
  assert.doesNotMatch(said(sheet()), /Fechar e guardar/u);
  await settle(() => press("Salvar mensalidades"));
  await waitFor("the save", () => sent.length === 1);
  const [{ enrollments, charges, sheet: written }] = sent as [SaveStudentLedgerInput];
  assert.deepEqual(
    enrollments.put.map(({ id, agreed }) => [id, agreed]),
    [[WAITING, true]],
  );
  assert.deepEqual([written?.enrollmentId, written?.renews], [WAITING, ENROLLMENT]);
  assert.equal(charges.put.length, 6);
});

const startOn = async (day: string): Promise<void> => {
  await fillIn(sheet(), { label: "Início", value: day });
  await settle(() => blur(fieldOf("Início", sheet())));
};
const both = (): StudentLedger =>
  published({ waiting: { agreed: true, contractId: WAITING, monthly: 25_000 } });
/** The one in the way, as the server tells its contract. */
function contractThere(): Record<string, object> {
  const ledger = both();
  const { source, terms } = contractOf({ ...ledger, enrollments: [ledger.enrollments[1]!] });
  return { "finance.contractRestructureSchedule": source, "finance.contractTerms": terms };
}
void test("a day of another enrollment is not taken, and the one in the way can be edited there", async () => {
  await openPage(both, { answers: contractThere() });
  await settle(() => press("Nova matrícula"));
  await waitFor("the sheet", () => title() === "Nova matrícula");
  assert.match(said(sheet()), /A matrícula 2027\.1 vai até 19\/06\/2027\. ?Editar contrato/u);
  await startOn("19/06/2027");
  assert.match(
    said(sheet()),
    /A matrícula 2027\.1 vai até 19\/06\/2027\. A nova pode começar em 20\/06\/2027\./u,
  );
  assert.equal(buttonOf("Criar matrícula").disabled, true);
  await startOn("20/06/2027");
  assert.doesNotMatch(said(sheet()), /A nova pode começar/u);
  await settle(() => buttonOf("Editar contrato").click());
  await waitFor("the contract", () => said(sheet()).includes("Revisar mudanças"));
  assert.equal(title(), "Editar contrato");
  assert.equal(valueOf("Fim"), "19/06/2027");
});

void test("with every month charged before, the sheet says so and waits for the installments", async () => {
  await openPage(() => chargedUntil(6), { search: `?renovarContrato=${ENROLLMENT}` });
  await waitFor("the sheet", () => title() === "Mensalidades da 2027.1");
  assert.match(said(sheet()), /O contrato anterior já cobrou até 10\/06\/2027\./u);
  assert.equal(buttonOf("Salvar mensalidades").disabled, true);
  await fillIn(sheet(), { label: "Parcelas", value: "1" });
  assert.equal(valueOf("1º vencimento"), "10/07/2027");
  assert.equal(valueOf("Mensalidade"), "R$ 250,00");
  assert.doesNotMatch(said(sheet()), /já cobrou até/u);
  assert.equal(buttonOf("Salvar mensalidades").disabled, false);
});

void test("the link to renew opens the tuition of the next one, and the list a new enrollment", async () => {
  await openPage(() => published(), { search: `?renovarContrato=${ENROLLMENT}` });
  await waitFor("the sheet", () => title() === "Mensalidades da 2027.1");
  await closePage();
  const list = "/contratos?situacao=EM_DIA";
  const search = `?novaMatricula=1&voltar=${encodeURIComponent(list)}`;
  await openPage(() => published(), { search });
  await waitFor("the sheet", () => title() === "Nova matrícula");
  // The way back to the list goes along.
  await settle(() => buttonOf("Combinar mensalidades").click());
  await waitFor("the other sheet", () => title() === "Mensalidades da 2027.1");
  await settle(() => sheet().querySelector<HTMLElement>("[aria-label=Fechar]")!.click());
  assert.deepEqual(visited, [list]);
});
