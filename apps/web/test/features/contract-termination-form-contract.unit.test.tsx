import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TerminationFormBody } from "../../src/features/students/profile/contract-termination-view";
import {
  terminationAmounts,
  terminationDraft,
  terminationStatusText,
  validateTermination,
  type TerminationDraft,
  type TerminationPreview,
} from "../../src/features/students/profile/contract-termination-state";
import { UndoConsequences } from "../../src/features/students/profile/undo-termination-dialog";
import {
  OpenTuitionQuestion,
  openTuition,
} from "../../src/features/students/profile/open-tuition-question";

const id = (last: number): string => `00000000-0000-4000-8000-00000000000${last}`;
const line = (sequence: number, dueDate: string): TerminationPreview["lines"][number] => ({
  id: id(sequence),
  sequence,
  dueDate,
  principalCents: 25_000,
  chargesCents: 0,
  version: "v",
  paidCents: 0,
});
const preview: TerminationPreview = {
  contractId: id(9),
  studentId: id(8),
  studentName: "Aluno Exemplo",
  today: "2026-02-15",
  earliestEffectiveDate: "2026-01-01",
  lastPaymentOn: "2026-01-20",
  openMaterialCents: 0,
  openPrincipalCents: 75_000,
  overduePrincipalCents: 50_000,
  waivedFuturePrincipalCents: 25_000,
  chargesCents: 700,
  defaultFeePct: 10,
  defaultFeeCents: 7500,
  lines: [
    { ...line(1, "2026-01-25"), chargesCents: 500 },
    { ...line(2, "2026-02-10"), chargesCents: 200 },
    line(3, "2026-03-10"),
  ],
  student: { status: "ACTIVE", otherContract: false, upcomingEnrollments: 0 },
  enrollments: [
    {
      id: id(7),
      className: "Turma Exemplo",
      earliestExitDate: "2026-01-20",
      scheduledChanges: false,
      scheduledExitDate: null,
      semesterPublished: false,
    },
  ],
  version: "v",
};
const draft = (next: Partial<TerminationDraft> = {}): TerminationDraft => ({
  commandId: id(6),
  ...terminationDraft(preview),
  reason: "Desistiu depois de duas aulas",
  ...next,
});

function form(values: TerminationDraft, shown = preview): string {
  return renderToStaticMarkup(
    <TerminationFormBody
      preview={shown}
      amounts={terminationAmounts(shown, values)}
      state={{
        draft: values,
        change: () => {},
        errors: {},
        refuse: () => {},
        bodyRef: { current: null },
        review: false,
        setReview: () => {},
        acknowledged: false,
        setAcknowledged: () => {},
        confirmationName: "",
        setConfirmationName: () => {},
      }}
      onRefresh={() => {}}
      onSubmit={() => {}}
      pending={false}
      refreshing={false}
      failure={undefined}
    />,
  );
}

void test("the form warns inside the dialog, names the contract's own fee and masks its dates", () => {
  const html = form(draft());
  assert.match(html, /dá para desfazer no Financeiro/);
  assert.match(html, /a multa é de 10%: R\$\s75,00/);
  assert.match(html, /name="termination-fee"[^>]*value="[^"]*75,00"/);
  assert.match(html, /10% do que falta pagar/);
  assert.match(html, /name="termination-effective-date"/);
  assert.match(html, /name="termination-due"/);
  assert.match(html, /Cobrar a mensalidade vencida em 25\/01\/2026/);
  assert.match(html, /O aluno passa para Desistente/);
  assert.match(html, /Sai da turma Turma Exemplo em 15\/02\/2026/);
  assert.doesNotMatch(html, /type="date"/);
});

void test("charging nothing creates no charge and needs no due date", () => {
  const values = draft({ waivedIds: [id(1), id(2)], feeCents: 0, charges: 0, dueDate: "" });
  const html = form(values);
  assert.match(html, /Nenhuma cobrança será criada/);
  assert.doesNotMatch(html, /name="termination-due"/);
  const { input } = validateTermination(preview, {
    draft: values,
    amounts: terminationAmounts(preview, values),
  });
  assert.deepEqual(input?.waivedInstallmentIds, [id(1), id(2)]);
  assert.equal(input?.feeCents, 0);
});

void test("late charges follow the installments still charged, and an earlier date releases more", () => {
  const one = terminationAmounts(preview, draft({ waivedIds: [id(1)], feeCents: 0 }));
  assert.equal(one.chargesCents, 200);
  assert.equal(one.settlement.totalCents, 25_200);
  const earlier = terminationAmounts(preview, draft({ effectiveDate: "20/01/2026", feeCents: 0 }));
  assert.deepEqual(earlier.overdue, []);
  assert.equal(earlier.settlement.releasedPrincipalCents, 75_000);
});

void test("a date before the contract began is refused beside the field", () => {
  const values = draft({ effectiveDate: "31/12/2025" });
  const { errors } = validateTermination(preview, {
    draft: values,
    amounts: terminationAmounts(preview, values),
  });
  assert.match(errors?.effectiveDate ?? "", /entre 01\/01\/2026 e hoje/);
});

void test("a pause starts without the fee, and another contract keeps the student's status", () => {
  assert.equal(terminationAmounts(preview, draft({ kind: "PAUSE" })).feeCents, 0);
  assert.match(terminationStatusText(preview, draft({ kind: "PAUSE" })), /passa para Trancado/);
  const renewed = { ...preview, student: { ...preview.student, otherContract: true } };
  assert.match(terminationStatusText(renewed, draft()), /outro contrato em vigor/);
});

void test("pausing or leaving asks about the tuition still open", () => {
  type Contracts = Parameters<typeof openTuition>[0];
  const contracts = [
    {
      id: id(9),
      schedules: [
        {
          kind: "TUITION",
          collection: { balanceCents: 225_000, count: 12, paidCount: 2, waivedCount: 1 },
        },
        {
          kind: "MATERIAL",
          collection: { balanceCents: 50_000, count: 1, paidCount: 0, waivedCount: 0 },
        },
      ],
    },
  ] as object as Contracts;
  const tuition = openTuition(contracts);
  assert.deepEqual(tuition, { kind: "open", contractIds: [id(9)], count: 9, cents: 225_000 });
  const html = renderToStaticMarkup(
    <OpenTuitionQuestion tuition={tuition} choice={null} missing onChoose={() => {}} />,
  );
  assert.match(html, /Há 9 mensalidades em aberto/);
  assert.match(html, /Escolha o que fazer/);
  assert.deepEqual(openTuition([]), { kind: "none" });
});

void test("what staff typed survives another kind, another date and a refreshed contract", () => {
  const zeroed = draft({ feeCents: 0, charges: 0, waivedIds: preview.lines.map((row) => row.id) });
  for (const next of [{ kind: "PAUSE" as const }, { effectiveDate: "11/02/2026" }, {}])
    assert.equal(terminationAmounts(preview, { ...zeroed, ...next }).settlement.totalCents, 0);
  const refreshed = { ...preview, defaultFeeCents: 9000, openPrincipalCents: 90_000 };
  const typed = terminationAmounts(refreshed, draft({ feeCents: 4500 }));
  assert.deepEqual([typed.feeCents, typed.feePct], [4500, 5]);
  assert.equal(terminationAmounts(refreshed, draft()).feeCents, 9000);
});

void test("an emptied fee is asked for, and the refusal is said beside the field", () => {
  const values = draft({ feeCents: null });
  const amounts = terminationAmounts(preview, values);
  assert.match(validateTermination(preview, { draft: values, amounts }).errors?.fee ?? "", /multa/);
});

void test("unusual choices are warned about and still accepted", () => {
  const values = draft({ effectiveDate: "10/01/2026", feeCents: 0, charges: 5000 });
  const shown: TerminationPreview = {
    ...preview,
    enrollments: [
      {
        ...preview.enrollments[0]!,
        scheduledChanges: true,
        scheduledExitDate: "2026-03-02",
        semesterPublished: true,
      },
    ],
  };
  const html = form(values, shown);
  assert.match(html, /pagamento em 20\/01\/2026, depois desta data/);
  assert.match(html, /saída da turma fica em 20\/01\/2026/);
  assert.match(html, /saída programada para 02\/03\/2026 será trocada/);
  assert.match(html, /volta para revisão/);
  assert.match(html, /Acima dos encargos calculados/);
  const amounts = terminationAmounts(shown, values);
  const { input } = validateTermination(shown, { draft: values, amounts });
  assert.deepEqual(input?.enrollmentIds, [id(7)]);
});

void test("ending a contract created twice leaves the student in the class", () => {
  const twice = { ...preview, student: { ...preview.student, otherContract: true } };
  const values = draft();
  const { input } = validateTermination(twice, {
    draft: values,
    amounts: terminationAmounts(twice, values),
  });
  assert.deepEqual(input?.enrollmentIds, []);
  assert.match(form(values, twice), /Continua na turma Turma Exemplo/);
});

void test("two open contracts are both ended, one at a time", () => {
  const contract = (last: number): object => ({
    id: id(last),
    schedules: [
      {
        kind: "TUITION",
        collection: { balanceCents: 30_000, count: 1, paidCount: 0, waivedCount: 0 },
      },
    ],
  });
  const tuition = openTuition([contract(1), contract(2)] as object as Parameters<
    typeof openTuition
  >[0]);
  assert.deepEqual(tuition, {
    kind: "open",
    contractIds: [id(1), id(2)],
    count: 2,
    cents: 60_000,
  });
  const html = renderToStaticMarkup(
    <OpenTuitionQuestion tuition={tuition} choice="END" missing={false} onChoose={() => {}} />,
  );
  assert.match(html, /em 2 contratos/);
  assert.match(html, /um contrato de cada vez/);
});

void test("undoing says what comes back, or what to do before it can", () => {
  const review: Parameters<typeof UndoConsequences>[0]["review"] = {
    contractId: id(9),
    terminationId: id(6),
    studentId: id(8),
    studentName: "Aluno Exemplo",
    kind: "WITHDRAWAL",
    effectiveDate: "2026-02-15",
    reopened: { count: 3, cents: 75_000 },
    settlementCents: 57_500,
    classes: ["Turma Exemplo"],
    archivedClasses: [],
    overCapacity: [{ className: "Turma Exemplo", enrolled: 9, capacity: 8 }],
    toRepublish: 1,
    studentStatus: "ACTIVE",
    blockers: [],
  };
  const html = renderToStaticMarkup(<UndoConsequences review={review} />);
  assert.match(html, /3 mensalidades voltam a ser cobradas: R\$\s750,00/);
  assert.match(html, /O acerto de R\$\s575,00/);
  assert.match(html, /volta a ser Ativo/);
  assert.match(html, /9 alunos para 8 vagas/);
  assert.match(html, /Publique de novo/);
  const blocked = renderToStaticMarkup(
    <UndoConsequences
      review={{ ...review, blockers: ["Cancele o recebimento e tente de novo."] }}
    />,
  );
  assert.match(blocked, /Cancele o recebimento/);
  assert.doesNotMatch(blocked, /voltam a ser cobradas/);
});
