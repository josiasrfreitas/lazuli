import assert from "node:assert/strict";
import { test } from "node:test";
import { previewStudentContract } from "../src/index.js";
import type { StudentContractPreviewInput } from "../src/student-contract-preview.js";
import { countInWords } from "../src/total-clause.js";
import { studentContractExamples } from "./support/student-contract-examples.js";

type Schedule = NonNullable<StudentContractPreviewInput["tuitionSchedule"]>;
const previewOf = (
  schedule: Schedule,
  change: Partial<StudentContractPreviewInput> = {},
): ReturnType<typeof previewStudentContract> =>
  previewStudentContract({
    ...studentContractExamples.EX2,
    tuitionSchedule: schedule,
    tuitionInstallmentsCents: schedule.map(({ cents }) => cents),
    firstTuitionDueDate: schedule[0]!.dueDate,
    nominalMonthlyCents: 30_000,
    onTimeMonthlyCents: 27_500,
    ...change,
  });
const equal: Schedule = [
  { dueDate: "2027-01-10", cents: 30_000 },
  { dueDate: "2027-02-10", cents: 30_000 },
  { dueDate: "2027-03-10", cents: 30_000 },
];
const LATE =
  "Em caso de atraso, além da perda do desconto, incidem multa moratória de 2%, juros de 1% ao mês e correção monetária pelo IPC.";
const PLAIN_LATE =
  "Em caso de atraso, incidem multa moratória de 2%, juros de 1% ao mês e correção monetária pelo IPC.";
const DISCOUNT =
  "Será concedido desconto de pontualidade, de caráter condicional, de R$ 25,00 em cada parcela paga até a data do vencimento.";

void test("equal installments are one sentence", () => {
  const preview = previewOf(equal);
  assert.deepEqual(preview.totalClause, {
    text: `§3º - O valor total do curso é de R$ 900,00, dividido em 3 (três) parcelas iguais e sucessivas de R$ 300,00 cada, a primeira com vencimento em 10/01/2027 e as demais no mesmo dia dos meses subsequentes. ${DISCOUNT} ${LATE}`,
  });
  assert.deepEqual(preview.tuition, { total: "R$ 900,00", payment: "3 × R$ 300,00" });
  assert.equal(preview.monthlyClause, undefined);
  assert.ok(!preview.clauseReview.some((note) => /nominal|mensal/iu.test(note)));
});

void test("other amounts, or other days, are told by a table", () => {
  const uneven = previewOf(
    equal.map((row, at) => ({ ...row, cents: [40_000, 25_000, 25_000][at]! })),
  );
  assert.deepEqual(uneven.totalClause, {
    text: "§3º - O valor total do curso é de R$ 900,00, a ser pago em 3 (três) parcelas, conforme o cronograma abaixo:",
    schedule: {
      header: ["PARCELA", "VALOR", "VENCIMENTO"],
      rows: [
        ["1/3", "R$ 400,00", "10/01/2027"],
        ["2/3", "R$ 250,00", "10/02/2027"],
        ["3/3", "R$ 250,00", "10/03/2027"],
      ],
    },
    rest: `${DISCOUNT} ${LATE}`,
  });
  const skipped = previewOf([equal[0]!, equal[1]!, { ...equal[2]!, dueDate: "2027-04-10" }]);
  assert.ok(skipped.totalClause?.schedule);
});

void test("a short month does not make the days different", () => {
  const dues = ["2027-01-31", "2027-02-28", "2027-03-31"];
  const preview = previewOf(dues.map((dueDate) => ({ dueDate, cents: 30_000 })));
  assert.equal(preview.totalClause?.schedule, undefined);
});

void test("without a discount nothing is said of one, and a single installment has its own words", () => {
  const none = previewOf(equal, { onTimeMonthlyCents: 30_000 });
  assert.ok(none.totalClause?.text.endsWith(`subsequentes. ${PLAIN_LATE}`));
  const [first] = equal;
  const single = [{ ...first!, cents: 90_000 }];
  const amounts = { nominalMonthlyCents: 90_000, onTimeMonthlyCents: 90_000 };
  assert.deepEqual(previewOf(single, amounts).totalClause, {
    text: `§3º - O valor total do curso é de R$ 900,00, a ser pago em parcela única, com vencimento em 10/01/2027. ${PLAIN_LATE}`,
  });
  assert.match(
    previewOf(single, { ...amounts, onTimeMonthlyCents: 87_500 }).totalClause!.text,
    /de R\$ 25,00 se a parcela for paga até a data do vencimento\. Em caso de atraso, além da perda/u,
  );
});

void test("the fixed discount comes off before the installments are told", () => {
  const net = equal.map((row) => ({ ...row, cents: 29_000 }));
  const fixed = previewOf(net, { fixedDiscountCents: 1_000, onTimeMonthlyCents: 26_500 });
  assert.match(
    fixed.totalClause!.text,
    /^§3º - O valor total do curso é de R\$ 900,00, com desconto fixo de R\$ 10,00 em cada parcela, ficando em R\$ 870,00, dividido em 3 \(três\) parcelas iguais e sucessivas de R\$ 290,00 cada/u,
  );
  assert.ok(fixed.totalClause!.text.includes("de R$ 25,00 em cada parcela paga"));
  assert.doesNotMatch(fixed.observations, /mensal/iu);
  const varies = previewOf(net, { fixedDiscountCents: 1_000, fixedDiscountVaries: true });
  assert.match(
    varies.totalClause!.text,
    /^§3º - O valor total do curso é de R\$ 870,00, dividido/u,
  );
});

void test("the contract by the month is the same as before", () => {
  for (const example of Object.values(studentContractExamples)) {
    const preview = previewStudentContract(example);
    assert.equal("totalClause" in preview, false);
  }
});

void test("counts in words are feminine", () => {
  assert.deepEqual(
    [1, 2, 12, 20, 21, 32, 60].map((count) => countInWords(count)),
    ["uma", "duas", "doze", "vinte", "vinte e uma", "trinta e duas", "sessenta"],
  );
});
