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
  earliestEffectiveDate: "2026-01-20",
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

function form(values: TerminationDraft): string {
  return renderToStaticMarkup(
    <TerminationFormBody
      preview={preview}
      amounts={terminationAmounts(preview, values)}
      state={{
        draft: values,
        change: () => {},
        errors: {},
        setErrors: () => {},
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
      mutationError={undefined}
    />,
  );
}

void test("the form warns inside the dialog, names the contract's own fee and masks its dates", () => {
  const html = form(draft());
  assert.match(html, /não dá para desfazer/);
  assert.match(html, /Multa deste contrato: 10%/);
  assert.match(html, /name="termination-fee"[^>]*value="10"/);
  assert.match(html, /name="termination-effective-date"/);
  assert.match(html, /name="termination-due"/);
  assert.match(html, /Cobrar a mensalidade vencida em 25\/01\/2026/);
  assert.match(html, /O aluno passa para Desistente/);
  assert.match(html, /Sai da turma Turma Exemplo em 15\/02\/2026/);
  assert.doesNotMatch(html, /type="date"/);
});

void test("charging nothing creates no charge and needs no due date", () => {
  const values = draft({ waivedIds: [id(1), id(2)], fee: "0", charges: 0, dueDate: "" });
  const html = form(values);
  assert.match(html, /Nenhuma cobrança será criada/);
  assert.doesNotMatch(html, /name="termination-due"/);
  const { input } = validateTermination(preview, {
    draft: values,
    amounts: terminationAmounts(preview, values),
  });
  assert.deepEqual(input?.waivedInstallmentIds, [id(1), id(2)]);
  assert.equal(input?.feePct, 0);
});

void test("late charges follow the installments still charged, and an earlier date releases more", () => {
  const one = terminationAmounts(preview, draft({ waivedIds: [id(1)], fee: "0" }));
  assert.equal(one.chargesCents, 200);
  assert.equal(one.settlement.totalCents, 25_200);
  const earlier = terminationAmounts(preview, draft({ effectiveDate: "20/01/2026", fee: "0" }));
  assert.deepEqual(earlier.overdue, []);
  assert.equal(earlier.settlement.releasedPrincipalCents, 75_000);
});

void test("a date before the last record is refused beside the field", () => {
  const values = draft({ effectiveDate: "19/01/2026" });
  const { errors } = validateTermination(preview, {
    draft: values,
    amounts: terminationAmounts(preview, values),
  });
  assert.match(errors?.effectiveDate ?? "", /entre 20\/01\/2026 e hoje/);
});

void test("a pause starts without the fee, and another contract keeps the student's status", () => {
  assert.equal(terminationDraft(preview, "PAUSE").fee, "0");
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
  assert.deepEqual(tuition, { kind: "open", contractId: id(9), count: 9, cents: 225_000 });
  const html = renderToStaticMarkup(
    <OpenTuitionQuestion tuition={tuition} choice={null} missing onChoose={() => {}} />,
  );
  assert.match(html, /Há 9 mensalidades em aberto/);
  assert.match(html, /Escolha o que fazer/);
  assert.deepEqual(openTuition([]), { kind: "none" });
});
