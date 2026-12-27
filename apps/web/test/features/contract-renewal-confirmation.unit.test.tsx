import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ContractConfirmationNotice } from "../../src/features/contracts/contract-confirmation-notice.js";
import { MissingTermsNotice } from "../../src/features/contracts/contract-late-terms.js";
import {
  initialRenewalFields,
  renewalSubmission,
  type RenewalTerms,
} from "../../src/features/contracts/contract-renewal-model.js";
import {
  setupTuitionPreview,
  setupValidation,
} from "../../src/features/contracts/contract-setup-model.js";

type Draft = Parameters<typeof renewalSubmission>[0];
type Submission = ReturnType<typeof renewalSubmission>;
const commandId = "00000000-0000-4000-8000-000000000009";
/** R$ 250 for 12 months; the largest discount leaves a R$ 200 floor. */
const data: RenewalTerms = {
  id: "00000000-0000-4000-8000-000000000001",
  updatedAt: new Date("2026-12-01T12:00:00Z"),
  student: { id: "00000000-0000-4000-8000-000000000002", fullName: "Aluna de teste" },
  payer: {
    id: "00000000-0000-4000-8000-000000000003",
    name: "Pagador de teste",
    documentType: null,
    documentNumber: null,
    additionalRg: null,
    phone: null,
    email: null,
  },
  endsOn: "2026-12-31",
  durationMonths: 12,
  monthlyAmountCents: 25_000,
  baseMonthlyAmountCents: 25_000,
  scholarshipPct: 0,
  scholarshipAgreement: null,
  installmentCount: 12,
  dueDay: 10,
  material: null,
  offer: {
    tuitionCeilingCents: 25_000,
    maximumDiscountPct: 20,
    punctualityDiscountPct: 0,
    interestRatePctMonthly: 1,
    cancellationFeePct: 20,
  },
};
const draft = (fields: Partial<Draft["fields"]>): Draft => ({
  data,
  commandId,
  firstDueDate: "10/01/2027",
  fields: { ...initialRenewalFields(data), ...fields },
});
const plain = (text: string): string => text.replaceAll("\u00A0", " ");
const asked = (result: Submission): { warnings: string[]; statement: string } | null =>
  result.status === "CONFIRM"
    ? {
        warnings: result.confirmation.warnings,
        statement: plain(result.confirmation.statement),
      }
    : null;
const keyOf = (result: Submission): string =>
  result.status === "CONFIRM" ? result.confirmation.key : "";

void it("sends usual terms, with the enrollment fee, without asking", () => {
  const result = renewalSubmission(draft({ enrollmentFee: "80.00" }), "");
  assert.equal(result.status, "READY");
  assert.equal(result.status === "READY" ? result.values.enrollmentFeeCents : null, 8000);
});

for (const [name, fields, expected] of [
  [
    "R$ 25 typed for R$ 250 under a R$ 200 floor",
    { monthlyAmount: "25.00" },
    {
      warnings: ["A mensalidade está abaixo do mínimo com o desconto máximo."],
      statement: "Confirmo a mensalidade de R$ 25,00, em 12 × R$ 25,00, com total de R$ 300,00.",
    },
  ],
  [
    "120 installments in 12 months",
    { paymentPlan: "special", installmentCount: "120" },
    {
      warnings: ["Há mais parcelas do que meses de contrato."],
      statement:
        "Confirmo a mensalidade de R$ 250,00, em 120 × R$ 25,00, com total de R$ 3.000,00.",
    },
  ],
] as const) {
  void it(`asks to confirm the values and then accepts ${name}`, () => {
    const current = draft(fields);
    const first = renewalSubmission(current, "");
    assert.deepEqual(asked(first), expected);
    assert.equal(renewalSubmission(current, keyOf(first)).status, "READY");
    // The form itself lets the person reach the confirmation.
    const { offer } = data;
    const setup = { fields: current.fields, offer };
    assert.deepEqual(setupValidation({ ...setup, commandId }), {});
    assert.notEqual(setupTuitionPreview(setup), null);
  });
}

const bookDueOn = (...dates: string[]): Partial<Draft["fields"]> => ({
  materialBooks: JSON.stringify([
    {
      stageId: data.id,
      acquisitionSemester: null,
      acquisition: {
        stageIds: [data.id],
        category: "ADULT",
        payment: "CASH",
        installmentCount: 1,
        quoteVersion: "a".repeat(64),
        expectedTotalCents: 10_000,
        schedule: dates.map((dueDate) => ({ externalInstallments: 1, dueDate })),
      },
    },
  ]),
});

void it("checks the dates of a book against the first due date, not the start of the term", () => {
  const following = draft(bookDueOn("2027-01-10", "2027-02-10"));
  assert.equal(renewalSubmission(following, "").status, "READY");
  // The term starts on 01/01, and the second date comes before the first.
  const inverted = draft(bookDueOn("2027-01-10", "2027-01-05"));
  assert.equal(renewalSubmission(inverted, "").status, "INVALID");
});

void it("keeps the agreed day 31 after a contract that ends in January", () => {
  const ending: typeof data = { ...data, endsOn: "2027-01-31", dueDay: 31 };
  const renewal = {
    ...draft({}),
    data: ending,
    firstDueDate: "28/02/2027",
    fields: initialRenewalFields(ending),
  };
  const kept = renewalSubmission(renewal, "");
  assert.equal(kept.status === "READY" ? kept.values.dueDay : null, 31);
  const moved = renewalSubmission({ ...renewal, firstDueDate: "15/02/2027" }, "");
  assert.equal(moved.status === "READY" && "dueDay" in moved.values, false);
});

void it("asks again when the values change after the confirmation", () => {
  const confirmed = keyOf(renewalSubmission(draft({ monthlyAmount: "25.00" }), ""));
  assert.equal(renewalSubmission(draft({ monthlyAmount: "26.00" }), confirmed).status, "CONFIRM");
});

void it("asks about the date of a book outside the term, not about the tuition", () => {
  const late = asked(renewalSubmission(draft(bookDueOn("2027-01-10", "2028-02-10")), ""));
  assert.deepEqual(late, {
    warnings: ["Há vencimento de livro fora da vigência do contrato."],
    statement:
      "Confirmo o vencimento de livro em 10/02/2028, fora da vigência de 01/01/2027 a 01/01/2028.",
  });
  const both = asked(
    renewalSubmission(
      draft({ ...bookDueOn("2027-01-10", "2028-02-10"), monthlyAmount: "25.00" }),
      "",
    ),
  );
  assert.match(
    both?.statement ?? "",
    /^Confirmo a mensalidade de R\$ 25,00.* Confirmo o vencimento/u,
  );
});

void it("asks again when a date changes after the confirmation", () => {
  const terms = draft({ monthlyAmount: "25.00" });
  const confirmed = keyOf(renewalSubmission(terms, ""));
  const moved = { ...terms, firstDueDate: "15/01/2027" };
  assert.equal(renewalSubmission(moved, confirmed).status, "CONFIRM");
  const longer = draft({ monthlyAmount: "25.00", endsOn: "10/01/2028" });
  assert.equal(renewalSubmission(longer, confirmed).status, "CONFIRM");
});

void it("names the values beside the checkbox and says why it did not finish", () => {
  const result = renewalSubmission(draft({ monthlyAmount: "25.00" }), "");
  if (result.status !== "CONFIRM") throw new Error("Expected a confirmation");
  const render = (invalid: boolean): string =>
    plain(
      renderToStaticMarkup(
        <ContractConfirmationNotice
          confirmation={result.confirmation}
          terms={{
            confirmedKey: "",
            asked: { key: invalid ? result.confirmation.key : "", times: 0 },
            confirm: () => {},
            ask: () => {},
          }}
        />,
      ),
    );
  assert.match(render(false), /Mínimo com o desconto máximo: R\$ 200,00/u);
  assert.match(render(false), /role="checkbox"/u);
  assert.match(render(false), /Confirmo a mensalidade de R\$ 25,00, em 12 × R\$ 25,00/u);
  assert.doesNotMatch(render(false), /role="alert"/u);
  assert.match(render(true), /role="alert"[^>]*>Confirme os valores/u);
});

type SentTerms = {
  sent: (number | null | undefined)[];
  fee: number | null | undefined;
  notice: string;
};
const lateTerms = (
  offer: Partial<RenewalTerms["offer"]>,
  typed: Partial<Draft["fields"]> = {},
): SentTerms => {
  const terms: typeof data = { ...data, offer: { ...data.offer, ...offer } };
  const fields = { ...initialRenewalFields(terms), ...typed };
  const result = renewalSubmission({ ...draft({}), data: terms, fields }, "");
  if (result.status !== "READY") throw new Error(result.status);
  const notice = renderToStaticMarkup(<MissingTermsNotice fields={fields} />);
  return {
    sent: [result.values.punctualityDiscountPct, result.values.interestRatePctMonthly],
    fee: result.values.fixedLateFeeCents,
    notice,
  };
};
void it("says which terms the renewed contract has not, and sends them as missing", () => {
  const none = lateTerms({
    punctualityDiscountPct: null,
    fixedLateFeeCents: null,
    interestRatePctMonthly: null,
  });
  assert.deepEqual(none.sent, [null, null]);
  assert.equal(none.fee, undefined);
  assert.match(none.notice, /desconto de pontualidade, multa por atraso e juros por atraso/);
  const one = lateTerms({ fixedLateFeeCents: 0, interestRatePctMonthly: null });
  assert.deepEqual(one.sent, [0, null]);
  assert.match(one.notice, /sem juros por atraso/);
});
void it("keeps zero as a term, and sends the ones filled in", () => {
  const zero = lateTerms({ fixedLateFeeCents: 0, interestRatePctMonthly: 0 });
  assert.deepEqual([zero.sent, zero.fee, zero.notice], [[0, 0], 0, ""]);
  const filled = lateTerms(
    { punctualityDiscountPct: null, fixedLateFeeCents: null, interestRatePctMonthly: null },
    { punctualityDiscountPct: "4", fixedLateFee: "10.00", interestRatePct: "1,5" },
  );
  assert.deepEqual([filled.sent, filled.fee, filled.notice], [[4, 1.5], 1000, ""]);
});
