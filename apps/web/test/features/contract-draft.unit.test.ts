import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ContractDraft } from "../../src/features/students/profile/contract-draft.js";
import type { StudentProfile } from "../../src/features/students/profile/logic.js";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

void it("keeps generation closed, exposes missing fields and does not copy private notes", () => {
  const profile = {
    contact: { fullName: "Aluno", birthDate: null },
    notes: "informação interna",
    address: null,
    guardian: null,
  } as StudentProfile;
  const markup = renderToStaticMarkup(
    React.createElement(ContractDraft, {
      profile,
      contractId: "contract",
      today: "2026-12-11",
      terms: {
        classLabel: "Turma 1",
        stages: ["S1"],
        tuitionInstallmentsCents: [24000],
        materialInstallmentsCents: [69500],
        firstTuitionDueDate: "2027-02-05",
        enrollmentFeeCents: 0,
        nominalMonthlyCents: 25000,
        onTimeMonthlyCents: 24000,
        priorMaterialPayments: [],
        financialRules: {
          interestPctMonthly: 1,
          cancellationFeePct: 20,
          discountIncludesDueDate: true,
          lateFeePct: null,
          correctionIndex: null,
        },
      },
    }),
  );
  assert.match(markup, /Confirmar contratante/);
  assert.match(markup, /CPF do aluno/);
  assert.match(markup, /<button[^>]*disabled[^>]*>.*Ver prévia.*<\/button>/);
  assert.doesNotMatch(markup, /informação interna|Prévia do contrato|Confirmo a isenção/);
  assert.match(markup, /<form[^>]*noValidate/i);
  for (const tag of markup.match(/<input\b[^>]*>/gu) ?? []) {
    assert.match(tag, /autoComplete="off"/i);
    assert.match(tag, /name="student-/);
    assert.match(tag, /placeholder=/);
  }
});
