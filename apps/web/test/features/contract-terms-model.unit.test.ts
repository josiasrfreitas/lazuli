import assert from "node:assert/strict";
import { it } from "node:test";

import {
  reachText,
  scopedPatch,
  shareCents,
  shareText,
  withShare,
  withTerm,
  termChanges,
  termForm,
  termGroups,
  termsPatch,
  type ContractTerms,
} from "../../src/features/students/profile/contract-terms-model.js";

const terms: ContractTerms = {
  fixedLateFeeCents: 0,
  scholarshipPct: 0,
  scholarshipAgreement: null,
  interestRatePctMonthly: 2,
  cancellationFeePct: 10,
  punctualityDiscountPct: 5,
  standardPunctualityDiscountPct: 5,
  maximumDiscountPct: null,
  tuitionCeilingCents: 25_000,
  baseMonthlyAmountCents: 25_000,
  monthlyAmountCents: 25_000,
};

void it("starts from the contract's terms in Brazilian notation", () => {
  const form = termForm(terms);
  assert.equal(form.baseMonthlyAmountCents, "250,00");
  assert.equal(form.interestRatePctMonthly, "2");
  assert.equal(form.maximumDiscountPct, "");
  assert.equal(form.scholarshipAgreement, "");
});

void it("sends only the terms staff changed", () => {
  const form = {
    ...termForm(terms),
    fixedLateFeeCents: "7,50",
    interestRatePctMonthly: "1,5",
    scholarshipAgreement: " Convênio ",
  };
  assert.deepEqual(termsPatch(terms, form), {
    patch: {
      fixedLateFeeCents: 750,
      interestRatePctMonthly: 1.5,
      scholarshipAgreement: "Convênio",
    },
    errors: {},
  });
  assert.deepEqual(termsPatch(terms, termForm(terms)), { patch: {}, errors: {} });
});

void it("keeps a term the contract never had empty, but never clears one it has", () => {
  const form = { ...termForm(terms), cancellationFeePct: "" };
  assert.deepEqual(Object.keys(termsPatch(terms, form).errors), ["cancellationFeePct"]);
  assert.deepEqual(termsPatch(terms, { ...termForm(terms), maximumDiscountPct: "" }).patch, {});
});

void it("empties interest or punctuality into no terms, shown apart from 0%", () => {
  const form = { ...termForm(terms), interestRatePctMonthly: "" };
  assert.deepEqual(termsPatch(terms, form), {
    patch: { interestRatePctMonthly: null },
    errors: {},
  });
  const [cleared] = termChanges({
    before: terms,
    after: { ...terms, interestRatePctMonthly: null },
  });
  assert.equal(cleared?.after, "Sem termos");
  const [zero] = termChanges({
    before: terms,
    after: { ...terms, interestRatePctMonthly: 0 },
  });
  assert.equal(zero?.after, "0%");
});

void it("rejects what the server would reject before asking for a preview", () => {
  const form = {
    ...termForm(terms),
    interestRatePctMonthly: "120",
    monthlyAmountCents: "0",
    punctualityDiscountPct: "abc",
  };
  assert.deepEqual(Object.keys(termsPatch(terms, form).errors).toSorted(), [
    "interestRatePctMonthly",
    "monthlyAmountCents",
    "punctualityDiscountPct",
  ]);
});

void it("lists each changed term with its unit, before and after", () => {
  const after = {
    ...terms,
    fixedLateFeeCents: 750,
    scholarshipPct: 50,
    monthlyAmountCents: 12_500,
  };
  assert.deepEqual(
    termChanges({ before: terms, after }).map(({ name, before, after: next }) => [
      name,
      before.replaceAll(/\s/gu, " "),
      next.replaceAll(/\s/gu, " "),
    ]),
    [
      ["scholarshipPct", "0%", "50%"],
      ["fixedLateFeeCents", "R$ 0,00", "R$ 7,50"],
      ["monthlyAmountCents", "R$ 250,00", "R$ 125,00"],
    ],
  );
});

void it("extends today's terms to the whole contract without a change to type", () => {
  const nothing = { before: terms, patch: {} };
  assert.deepEqual(scopedPatch(nothing, "UPCOMING"), {});
  assert.deepEqual(scopedPatch(nothing, "ALL"), { interestRatePctMonthly: 2 });
  const patch = { fixedLateFeeCents: 500 };
  assert.deepEqual(scopedPatch({ before: terms, patch }, "ALL"), patch);
});

void it("says what happens to overdue tuition", () => {
  const none = { count: 0, beforeCents: 0, afterCents: 0 };
  const reach = { scope: "UPCOMING" as const, keepingOldTerms: 2, overdue: none };
  assert.match(reachText(reach)!, /continuam como estavam: 2/);
  assert.equal(reachText({ ...reach, keepingOldTerms: 0 }), null);
  const overdue = { count: 1, beforeCents: 51_000, afterCents: 52_000 };
  assert.match(reachText({ scope: "ALL", keepingOldTerms: 0, overdue })!, /510,00 para .*520,00/);
});

void it("takes interest and discounts in reais and keeps the percentage the contract needs", () => {
  const form = termForm(terms);
  assert.equal(shareCents(form, { name: "interestRatePctMonthly", fixedDiscountCents: null }), 500);
  assert.equal(shareText(form, "interestRatePctMonthly"), "2%");
  const typed = withShare(form, {
    name: "punctualityDiscountPct",
    cents: 2500,
    fixedDiscountCents: null,
  });
  assert.equal(shareText(typed, "punctualityDiscountPct"), "10%");
  assert.deepEqual(termsPatch(terms, typed).patch, { punctualityDiscountPct: 10 });
  const none = withShare(form, {
    name: "interestRatePctMonthly",
    cents: null,
    fixedDiscountCents: null,
  });
  const zero = withShare(form, {
    name: "interestRatePctMonthly",
    cents: 0,
    fixedDiscountCents: null,
  });
  assert.equal(shareText(none, "interestRatePctMonthly"), "Sem termos");
  assert.equal(shareText(zero, "interestRatePctMonthly"), "0%");
  assert.deepEqual(termsPatch(terms, none).patch, { interestRatePctMonthly: null });
  assert.deepEqual(termsPatch(terms, zero).patch, { interestRatePctMonthly: 0 });
});

void it("gives back every cent typed, whatever the tuition", () => {
  for (const monthlyAmountCents of [9990, 33_333, 25_000, 128_750])
    for (const cents of [1, 99, 733, 2250]) {
      const form = termForm({ ...terms, monthlyAmountCents });
      const typed = withShare(form, {
        name: "interestRatePctMonthly",
        cents,
        fixedDiscountCents: null,
      });
      assert.equal(
        shareCents(typed, { name: "interestRatePctMonthly", fixedDiscountCents: null }),
        cents,
      );
    }
});

void it("works out the tuition charged from the scholarship and sends only what was typed", () => {
  const half = withShare(termForm(terms), {
    name: "scholarshipPct",
    cents: 12_500,
    fixedDiscountCents: null,
  });
  assert.equal(half.monthlyAmountCents, "125,00");
  assert.deepEqual(termsPatch(terms, half).patch, { scholarshipPct: 50 });
  const raised = withTerm(termForm(terms), { name: "baseMonthlyAmountCents", value: 30_000 });
  assert.equal(raised.monthlyAmountCents, "300,00");
});

void it("a share in reais is taken from the tuition already without the fixed discount", () => {
  const form = { ...termForm(terms), monthlyAmountCents: "250,00" };
  const share = { name: "punctualityDiscountPct", fixedDiscountCents: 1000 } as const;
  const typed = withShare(form, { ...share, cents: 2400 });
  assert.equal(typed.punctualityDiscountPct, "10");
  assert.equal(shareCents(typed, share), 2400);
});

void it("reads the terms of a total in reais, without a monthly amount to change", () => {
  const before = { ...terms, monthlyAmountCents: 30_000, punctualityDiscountPct: 8.3333 };
  const [change] = termChanges({
    before,
    after: { ...before, punctualityDiscountPct: 10 },
    totalLess: 0,
  });
  assert.deepEqual(
    [change!.before, change!.after].map((text) => text.replaceAll(/\s/gu, " ")),
    ["R$ 25,00", "R$ 30,00"],
  );
  const names = termGroups(true).flatMap(({ fields }) => fields.map(({ name }) => name));
  assert.equal(names.includes("baseMonthlyAmountCents"), false);
  assert.equal(names.includes("scholarshipPct"), false);
  assert.equal(names.length, termGroups(false).flatMap(({ fields }) => fields).length - 2);
});
