import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { addCalendarMonths } from "@lazuli/domain";
import { contractBookDueDates } from "@lazuli/validators";
import type { ReactElement } from "react";
import {
  mount,
  press,
  settle,
  type,
  waitFor,
  type Answer,
  type Wire,
} from "../support/trpc-dom.js";

const { NewContractDialog } = await import("../../src/features/contracts/contracts-page.js");
const { default: copyPt } = await import("../../src/i18n/pt.js");
const { ContinuityDialog } = await import("../../src/features/continuity/continuity-dialog.js");
const { contractInputFromFields, emptyContractFields } =
  await import("../../src/features/contracts/contract-form-model.js");
const { useEnrollmentContract, useEnrollmentFlow } =
  await import("../../src/features/students/new-student/new-student-state.js");
const { TermSection } =
  await import("../../src/features/students/new-student/modal/contract-sections.js");
const { toDateOnlySaoPaulo, formatDateOnlyBR } = await import("../../src/lib/format.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const offer = {
  tuitionCeilingCents: 25_000,
  maximumDiscountPct: 20,
  punctualityDiscountPct: 0,
  interestRatePctMonthly: 1,
  cancellationFeePct: 20,
};
const terms = {
  id: "00000000-0000-4000-8000-000000000001",
  updatedAt: new Date("2026-12-01T12:00:00Z"),
  student: { id: "00000000-0000-4000-8000-000000000002", fullName: "Aluna de teste" },
  payer: { id: "00000000-0000-4000-8000-000000000003", name: "Pagador de teste" },
  endsOn: "2026-12-31",
  durationMonths: 12,
  monthlyAmountCents: 25_000,
  baseMonthlyAmountCents: 25_000,
  scholarshipPct: 0,
  scholarshipAgreement: null,
  installmentCount: 12,
  dueDay: 10,
  material: null,
  offer,
};
/** Someone with a contract to renew and no class under way: only the terms are agreed on. */
const continuity = {
  student: terms.student,
  today: "2026-12-26",
  studies: [],
  entry: null,
  classes: [],
  ownedStageIds: [],
  finance: {
    overdueCents: 0,
    contracts: [{ id: terms.id, startsOn: "2026-01-01", endsOn: terms.endsOn, renewable: true }],
  },
};
let saved: Wire = null;
const answer: Answer = (path, input) => {
  if (path === "continuity.read") return { data: continuity };
  if (path === "continuity.save") saved = input;
  if (path === "finance.readContractOffer") return { data: offer };
  return { data: path === "finance.renewalTerms" ? terms : null };
};
const today = toDateOnlySaoPaulo(new Date());
const later = (months: number): string => addCalendarMonths(today, months);
const value = (name: string): string | undefined =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
const NOTICE = "O primeiro vencimento está fora da vigência do contrato.";
const warned = (): boolean => document.body.textContent?.includes(NOTICE) ?? false;
const edit = (name: string, text: string): Promise<void> =>
  settle(() => type(`input[name="${name}"]`, text));

void it("keeps the first due date of a new contract when the term changes", async () => {
  unmount = await mount(
    <NewContractDialog open onOpenChange={() => {}} onCreated={() => {}} />,
    answer,
  );
  await waitFor("the suggestion", () => value("billingFirstDueDate") === today);
  assert.equal(warned(), false);
  await edit("endsOn", later(6));
  assert.equal(value("billingFirstDueDate"), today);
  assert.equal(warned(), false);
  await edit("firstDueDate", later(2));
  assert.equal(value("billingFirstDueDate"), today);
  assert.equal(warned(), true);
  await edit("billingFirstDueDate", later(3));
  assert.equal(value("firstDueDate"), later(2));
  assert.equal(warned(), false);
});

type SectionProps = Parameters<typeof TermSection>[0];
void it("keeps the first due date of a new student when the term changes", async () => {
  function Registration(): ReactElement {
    const data = useEnrollmentContract(useEnrollmentFlow("contract"), today);
    // The dates of the term only read the contract of the registration.
    const model = data as object as SectionProps["model"];
    const fold = { open: true, onToggle: () => {} } as object as SectionProps["fold"];
    return <TermSection model={model} draft={{} as SectionProps["draft"]} fold={fold} />;
  }
  unmount = await mount(<Registration />, answer);
  const due = formatDateOnlyBR(later(1));
  assert.equal(value("billingFirstDueDate"), due);
  await edit("endsOn", formatDateOnlyBR(later(6)));
  await edit("firstDueDate", formatDateOnlyBR(later(2)));
  assert.equal(value("billingFirstDueDate"), due);
  assert.equal(warned(), true);

  await edit("billingFirstDueDate", formatDateOnlyBR(later(4)));
  assert.equal(warned(), false);
});

void it("keeps the first due date of a renewal, and accepts one outside the term", async () => {
  let closed = false;
  const close = (): void => {
    closed = true;
  };
  unmount = await mount(
    <ContinuityDialog title="Renovar contrato" studentId={terms.student.id} onClose={close} />,
    answer,
  );
  const step = (name: string): Promise<void> => settle(() => press(name));
  await waitFor("the conversation", () => document.querySelector("form") !== null);
  await step(copyPt.guardianAndTerm);
  // The day the student already pays on, in the first month after the old contract.
  await waitFor("the suggestion", () => value("renewal-first-due") === "10/01/2027");
  await edit("firstDueDate", "2027-02-01");
  await edit("endsOn", "2027-12-01");
  assert.equal(value("renewal-first-due"), "10/01/2027");
  assert.equal(warned(), true);
  await step(copyPt.review);
  assert.equal(value("renewal-first-due"), undefined);
  assert.equal(warned(), true);
  const submit = (): Promise<void> => settle(() => document.querySelector("form")?.requestSubmit());
  await submit();
  // Values unlike the usual ones are confirmed once before they are sent.
  if (!saved) await submit();
  await waitFor("the save", () => closed);
  const { contract } = saved as object as { contract: { startsOn: string; firstDueDate: string } };
  assert.equal(contract.startsOn, "2027-02-01");
  assert.equal(contract.firstDueDate, "2027-01-10");
});

const book = {
  stageId: terms.id,
  acquisitionSemester: null,
  acquisition: {
    stageIds: [terms.id],
    category: "ADULT",
    payment: "CASH",
    installmentCount: 1,
    quoteVersion: "a".repeat(64),
    expectedTotalCents: 10_000,
    schedule: [{ externalInstallments: 1 }, { externalInstallments: 1 }],
  },
};
void it("sends the first due date as typed, outside the term, and its books follow it", () => {
  const parsed = contractInputFromFields(
    {
      ...emptyContractFields,
      materialBooks: JSON.stringify([book]),
      studentId: terms.student.id,
      payerId: terms.payer.id,
      agreedOn: "01/01/2027",
      firstDueDate: "01/02/2027",
      endsOn: "01/02/2028",
      billingFirstDueDate: "10/01/2027",
      monthlyAmount: "250.00",
    },
    terms.id,
  );
  assert.equal(parsed.success && parsed.data.startsOn, "2027-02-01");
  assert.equal(parsed.success && parsed.data.firstDueDate, "2027-01-10");
  assert.deepEqual(parsed.success && contractBookDueDates(parsed.data), [
    "2027-01-10",
    "2027-02-10",
  ]);
});
