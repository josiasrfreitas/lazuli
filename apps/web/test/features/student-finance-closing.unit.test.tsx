import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { removeEnrollment } from "@lazuli/domain/student-ledger";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { press, settle, waitFor, type Answer } from "../support/trpc-dom.js";
import {
  check,
  closePage,
  fill,
  openPage,
  panel,
  said,
  submit,
} from "../support/student-finance-page.js";
import {
  ENROLLMENT,
  STUDENT,
  TODAY,
  chargeId,
  studentLedger,
  tuition,
} from "../support/student-ledger.js";

afterEach(closePage);
const STAY = "00000000-0000-4000-8000-000000004001";
const ENTRY = "00000000-0000-4000-8000-000000004002";
const OTHER = "00000000-0000-4000-8000-000000004003";
const stay = (id: string, about: { name: string; from: string }): object => ({
  id,
  classId: id,
  ...about,
  to: null,
});
const open = (patch: object = {}): object => ({
  leavesFrom: "2026-08-10",
  scheduled: false,
  attended: true,
  entries: [],
  ...patch,
});
function enrolled(
  charges = [
    tuition(1, { due: "2026-10-26" }),
    tuition(2, { due: "2026-11-26" }),
    tuition(3, { due: "2027-01-11" }),
    tuition(4, { due: "2027-02-10" }),
    tuition(5, { due: "2027-02-10", kind: "MATERIAL", description: "Livro 2" }),
  ],
): StudentLedger {
  const ledger = studentLedger(charges);
  ledger.enrollments[0]!.classes = [
    stay(STAY, { name: "Turma inventada", from: "2026-08-10" }),
  ] as never;
  ledger.details.openStays = { [STAY]: open() } as never;
  return ledger;
}
function wire(now: StudentLedger): { sent: SaveStudentLedgerInput[]; answer: Answer } {
  const sent: SaveStudentLedgerInput[] = [];
  return {
    sent,
    answer: (_path, input) => {
      sent.push(input as SaveStudentLedgerInput);
      return { data: now };
    },
  };
}
const start = async (): Promise<void> => {
  await settle(() => press("Encerrar"));
  await waitFor("the panel", () => said(panel()).includes("O que aconteceu"));
};
const canceled = ({ charges }: SaveStudentLedgerInput): string[] =>
  charges.put.filter((row) => row.canceled).map(({ id }) => id);

void test("the button says what ending does, and what is late stays owed", async () => {
  const now = enrolled();
  const { sent, answer } = wire(now);
  await openPage(() => now, { onWrite: answer });
  await start();
  assert.equal(said(submit()), "Encerrar e cancelar 2 parcelas");
  assert.match(said(panel()), /Deixa de ser cobradoR\$ 450,00|Deixa de ser cobradoR\$ 500,00/u);
  assert.match(said(panel()), /Sai da turma Turma inventada\./u);
  assert.match(said(panel()), /Passa de Ativo para Desistente.*desfazer/u);
  assert.equal(panel().querySelector("input[type=text][required]"), null);
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.deepEqual(canceled(sent[0]!), [chargeId(3), chargeId(4)]);
  assert.deepEqual(sent[0]!.closing, {
    enrollmentId: ENROLLMENT,
    reason: "DROPPED",
    on: TODAY,
    leaving: [{ stayId: STAY, on: TODAY }],
  });
});

void test("late charges are chosen one by one, and what is left becomes a single one", async () => {
  const now = enrolled();
  const { sent, answer } = wire(now);
  await openPage(() => now, { onWrite: answer });
  await start();
  await settle(() => press("Escolher quais"));
  await check("26/10/2026");
  assert.equal(said(submit()), "Encerrar e cancelar 3 parcelas");
  await check("Juntar o que fica");
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  const created = sent[0]!.charges.put.filter(({ kind }) => kind === "OTHER");
  assert.deepEqual(
    created.map(({ description, due }) => [description, due]),
    [["Acerto da saída", TODAY]],
  );
  // November with its late fee and interest, and the book.
  assert.ok(created[0]!.cents > 50_000);
  assert.deepEqual(canceled(sent[0]!).length, 5);
});

void test("the ones ahead go together, and one of them stays when the person chooses", async () => {
  const now = enrolled([tuition(3, { due: "2027-01-11" }), tuition(4, { due: "2027-02-10" })]);
  const { sent, answer } = wire(now);
  await openPage(() => now, { onWrite: answer });
  await start();
  assert.doesNotMatch(said(panel()), /Marque as que/u);
  await settle(() => press("Escolher quais"));
  // It opens as it was: all of them are cancelled until one is taken out.
  assert.equal(said(submit()), "Encerrar e cancelar 2 parcelas");
  await check("11/01/2027");
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.deepEqual(canceled(sent[0]!), [chargeId(4)]);
});

void test("a fee is only there when asked, starts empty and is not offered to who finished", async () => {
  const now = enrolled([]);
  const { sent, answer } = wire(now);
  await openPage(() => now, { onWrite: answer });
  await start();
  assert.doesNotMatch(said(panel()), /Multa de rescisão/u);
  await settle(() => press("Cobrar multa"));
  assert.match(said(panel()), /Multa de rescisão/u);
  await fill("Multa de rescisão", "9000");
  assert.match(said(panel()), /Continua a deverR\$ 90,00/u);
  await settle(() => press("Concluiu"));
  assert.doesNotMatch(said(panel()), /Multa de rescisão|Cobrar multa|Continua a dever/u);
  assert.equal(said(submit()), "Encerrar matrícula");
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.equal(sent[0]!.charges.put.length, 0);
  assert.equal(sent[0]!.closing?.reason, "COMPLETED");
});

void test("a class that leads to another enrollment is kept unless the person says otherwise", async () => {
  const now = enrolled([]);
  const next = stay(ENTRY, { name: "Turma seguinte", from: "2027-02-22" });
  now.enrollments.push({
    ...now.enrollments[0]!,
    id: OTHER,
    contractId: OTHER,
    start: "2027-02-10",
    end: "2027-08-10",
    classes: [next] as never,
  });
  now.details.openStays = {
    [STAY]: open({ entries: [ENTRY] }),
    [ENTRY]: open({ scheduled: true, attended: false }),
  } as never;
  const { sent, answer } = wire(now);
  await openPage(() => now, { onWrite: answer });
  await start();
  assert.match(said(panel()), /Turma seguinte, da matrícula 2027\.1, continua marcada/u);
  assert.match(said(panel()), /A situação continua Ativo/u);
  await check("Sai também da turma Turma inventada");
  assert.match(said(panel()), /A entrada marcada na turma Turma seguinte é cancelada/u);
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.deepEqual(sent[0]!.closing?.leaving, [
    { stayId: STAY, on: TODAY },
    { stayId: ENTRY, on: null },
  ]);
});

void test("a day that cannot be is said, and nothing is sent with it", async () => {
  const now = enrolled();
  await openPage(() => now);
  await start();
  await fill("Dia", "01/01/2025");
  await settle(() => (document.activeElement as HTMLElement | null)?.blur());
  assert.match(said(panel()), /Escolha um dia entre 10\/08\/2026 e hoje/u);
  assert.equal(submit().disabled, true);
});

void test("a wrong record leaves with its charges; a class only attended keeps it", async () => {
  const now = enrolled([tuition(3, { due: "2027-01-11" })]);
  now.details.openStays = { [STAY]: open({ attended: false }) } as never;
  const { sent, answer } = wire(now);
  await openPage(() => now, { onWrite: answer });
  await start();
  await settle(() => press("Cadastro errado"));
  assert.match(said(panel()), /1 cobrança sem pagamento é excluída/u);
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length === 1);
  assert.deepEqual(sent[0]!.charges.remove, [chargeId(3)]);
  assert.deepEqual(sent[0]!.closing?.leaving, [{ stayId: STAY, on: null }]);
  assert.equal(removeEnrollment(now, { enrollmentId: ENROLLMENT }).enrollments.length, 0);
});

/** Two contracts at once, with the attended class put by hand in the one that is wrong. */
function twice(patch: object = {}): StudentLedger {
  const now = enrolled([]);
  now.enrollments.push({
    ...now.enrollments[0]!,
    id: OTHER,
    contractId: OTHER,
    end: "2027-02-10",
    classes: [],
    ...patch,
  });
  now.details.semesters[OTHER] = ["2026.2 certa"];
  now.classes = [{ id: STAY, name: "Turma inventada", semesterId: chargeId(90) }];
  now.semesters = [
    { id: chargeId(90), name: "2026.2", start: "2026-08-01", end: "2026-12-31" },
  ] as never;
  return now;
}
const stays = [stay(STAY, { name: "Turma inventada", from: "2026-08-10" })] as never;
const HISTORY =
  /O aluno já teve presença na turma Turma inventada, então ela continua no cadastro, sem contrato\./u;
const SOMEWHERE =
  /A turma Turma inventada tem presença e continua no histórico do aluno, na matrícula que coincide com as datas\./u;
for (const [name, ledger, expected] of [
  [
    "moves to the only one of those dates",
    () => twice(),
    /A turma Turma inventada tem presença e passa para a matrícula 2026\.2 certa\./u,
  ],
  [
    "stays in the one that already has it",
    () => twice({ classes: stays }),
    /A turma Turma inventada tem presença e continua na matrícula 2026\.2 certa\./u,
  ],
  ["names none while its last day is unknown", () => ({ ...twice(), classes: [] }), SOMEWHERE],
  [
    "names none when the other has no contract",
    () => twice({ contractId: null, agreed: false }),
    SOMEWHERE,
  ],
  [
    "is only history when no other has those dates",
    () => twice({ start: "2027-02-10", end: "2027-08-10" }),
    HISTORY,
  ],
  [
    "says no presence of a class already left",
    () => {
      const now = twice();
      now.details.openStays = {};
      return now;
    },
    /O aluno já saiu da turma Turma inventada, então ela fica no histórico\./u,
  ],
] as const)
  void test(`an attended class of a wrong record ${name}`, async () => {
    const now = ledger();
    await openPage(() => now);
    await settle(() => press("Matrícula 2026.2Turma inventada"));
    await start();
    assert.doesNotMatch(said(panel()), /Turma inventada tem presença/u);
    await settle(() => press("Cadastro errado"));
    assert.match(said(panel()), expected);
    assert.equal(submit().disabled, false);
  });

void test("undoing says the situation the student goes back to, and an old ending is there too", async () => {
  const now = enrolled();
  const ending = {
    at: "2026-12-20T12:00:00.000Z",
    text: "Matrícula 2026.2 encerrada (desistiu)",
    undone: false,
    enrollments: [],
    charges: [],
    others: [],
  };
  now.changes = [
    { ...ending, id: chargeId(80) },
    { ...ending, id: chargeId(81), at: "2026-12-22T12:00:00.000Z", text: "Outra mudança" },
  ];
  now.details.returnsTo = { [chargeId(80)]: { only: "ACTIVE", since: "ACTIVE" } };
  now.details.endedElsewhere = [
    {
      contractId: STUDENT,
      enrollmentId: ENROLLMENT,
      on: "2026-12-21",
      at: "2026-12-21T12:00:00.000Z",
      kind: "WITHDRAWAL",
    },
  ];
  await openPage(() => now);
  await settle(() => press("Ver mudanças"));
  const text = said(panel());
  assert.match(text, /O aluno volta para Ativo\./u);
  const places = ["Outra mudança", "rescindida na tela antiga, em 21/12/2026", "(desistiu)"].map(
    (part) => text.indexOf(part),
  );
  assert.ok(places[0]! >= 0 && places[0]! < places[1]! && places[1]! < places[2]!, text);
  assert.match(text, /Desfazer rescisão/u);
});
