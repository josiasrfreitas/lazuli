import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement, type ReactElement } from "react";
import { mount, settle, press } from "../support/trpc-dom.js";
import type { EnrollmentModel } from "../../src/features/students/new-student/new-student-dialog.js";
const { useEnrollmentDocuments } =
  await import("../../src/features/student-documents/use-enrollment-documents.js");
const { EnrollmentDialogView } =
  await import("../../src/features/students/new-student/modal/enrollment-modal.js");
const { useEnrollmentFlow, useEnrollmentContract, useEnrollmentIdentity } =
  await import("../../src/features/students/new-student/new-student-state.js");
const { default: copyPt } = await import("../../src/i18n/pt.js");

function Registration({
  initialCandidateId,
  minor,
  pending = false,
  registered = false,
}: {
  initialCandidateId?: string;
  minor: boolean;
  pending?: boolean;
  registered?: boolean;
}): ReactElement {
  const identity = useEnrollmentIdentity(initialCandidateId);
  const flow = useEnrollmentFlow("contract");
  const data = useEnrollmentContract(flow, "2026-01-01");
  const model: Partial<EnrollmentModel> = {
    ...identity,
    ...flow,
    ...data,
    minor,
    pending,
    today: "2026-01-01",
    documents: useEnrollmentDocuments({ identity, flow, studentId: undefined }),
    state: {
      ...identity.state,
      fields: {
        ...identity.state.fields,
        fullName: "Aluno de teste",
        guardianName: "Responsável de teste",
      },
    },
    contract: {
      ...data.contract,
      errors: pending ? { payerName: "Campo obrigatório." } : {},
      fields: registered
        ? {
            ...data.contract.fields,
            payerMode: "existing",
            payerId: "00000000-0000-4000-8000-000000000011",
            payerName: "Pagador de teste",
          }
        : data.contract.fields,
    },
  };
  return createElement(EnrollmentDialogView, { model: model as EnrollmentModel });
}
const input = (name: string): HTMLInputElement | null =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
void it("uses one enrollment form with masked dates, currency and an editable installment count", async (context) => {
  context.after(await mount(createElement(Registration, { minor: false }), () => ({ data: null })));
  assert.equal(document.forms.length, 1);
  const form = document.forms[0]!;
  assert.ok(form.noValidate);
  assert.equal(document.querySelector("button[type=submit]")?.getAttribute("form"), form.id);
  for (const name of ["firstDueDate", "endsOn", "agreedOn", "billingFirstDueDate"]) {
    const field = input(name);
    assert.equal(field?.placeholder, "dd/mm/aaaa");
    assert.equal(field?.inputMode, "numeric");
  }
  for (const name of [
    "firstDueDate",
    "endsOn",
    "agreedOn",
    "billingFirstDueDate",
    "monthlyAmount",
    "installmentCount",
    "payerName",
    "payerCpf",
    "payerPhone",
    "payerRg",
    "payerEmail",
  ]) {
    assert.ok(input(name)?.placeholder, name);
    assert.equal(input(name)?.autocomplete, "off", name);
  }
  assert.equal(input("installmentCount")?.inputMode, "numeric");
  assert.equal(input("installmentCount")?.placeholder, "12");
  const monthly = input("monthlyAmount");
  assert.ok(monthly);
  assert.ok(Object.hasOwn(monthly.dataset, "currencyInput"));
});
for (const minor of [true, false]) {
  void it(`suggests the ${minor ? "guardian" : "student"} as payer and allows another payer`, async (context) => {
    context.after(await mount(createElement(Registration, { minor }), () => ({ data: null })));
    assert.equal(input("payerName")?.value, minor ? "Responsável de teste" : "Aluno de teste");
    await settle(() => press(copyPt.someoneElse));
    for (const name of ["payerName", "payerCpf", "payerRg", "payerPhone", "payerEmail"])
      assert.ok(input(name), name);
    assert.equal(input("payerName")?.getAttribute("role"), "combobox");
  });
}
void it("hides editable details for an existing payer", async (context) => {
  context.after(
    await mount(createElement(Registration, { minor: false, registered: true }), () => ({
      data: null,
    })),
  );
  assert.ok(document.body.textContent?.includes("Pagador de teste"));
  for (const name of ["payerName", "payerCpf", "payerRg", "payerPhone", "payerEmail"])
    assert.equal(input(name), null);
});
void it("disables editing while pending and shows field errors", async (context) => {
  context.after(
    await mount(createElement(Registration, { minor: false, pending: true }), () => ({
      data: null,
    })),
  );
  assert.ok(document.querySelector("fieldset[disabled]"));
  assert.equal(input("payerName")?.getAttribute("aria-invalid"), "true");
  assert.ok(document.body.textContent?.includes("Campo obrigatório."));
});
