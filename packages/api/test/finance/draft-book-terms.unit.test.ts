import assert from "node:assert/strict";
import { it } from "node:test";
import { draftBookTerms } from "../../src/finance/draft-book-terms.js";

const books = ["S1", "S2"].map((stageCode) => ({ stageCode, stageId: stageCode }));
const plan = {
  contractId: "new",
  startsOn: "2027-01-01",
  asOf: "2026-12-11",
  planned: books.map(({ stageId }) => ({ stageId, stage: { internalCode: stageId } })),
  history: [],
  sales: [],
  payments: [],
};
const paid = { contractId: "old", paidOn: "2026-01-15", books };

void it("keeps the agreed order, and blocks a partial or unknown material price", () => {
  const sale = { ...plan, sales: books.toReversed(), payments: [[69500], [69500]] };
  assert.deepEqual(draftBookTerms(sale), {
    stages: ["S1", "S2"],
    materialInstallmentsCents: [69500, 69500],
    priorMaterialPayments: [],
  });
  assert.equal(
    draftBookTerms({ ...sale, sales: books.slice(0, 1) }).materialInstallmentsCents,
    null,
  );
  assert.equal(draftBookTerms({ ...sale, payments: [null] }).materialInstallmentsCents, null);
});

void it("requires a unique paid acquisition for every planned book to show zero", () => {
  assert.deepEqual(draftBookTerms({ ...plan, history: [paid] }), {
    stages: [],
    materialInstallmentsCents: [],
    priorMaterialPayments: [{ books: ["S1", "S2"], paidOn: "2026-01-15" }],
  });
  for (const history of [
    [],
    [paid, paid],
    [{ ...paid, books: books.slice(0, 1) }],
    [{ ...paid, contractId: "new" }],
    [{ ...paid, paidOn: "2027-01-15" }],
  ]) {
    assert.equal(draftBookTerms({ ...plan, history }).materialInstallmentsCents, null);
  }
});

void it("charges books bought on this contract and prints a planned book paid earlier as prior", () => {
  const [first, second] = books;
  const mixed = {
    ...plan,
    sales: [second!],
    payments: [[69500]],
    history: [{ ...paid, books: [first!] }],
  };
  assert.deepEqual(draftBookTerms(mixed), {
    stages: ["S2"],
    materialInstallmentsCents: [69500],
    priorMaterialPayments: [{ books: ["S1"], paidOn: "2026-01-15" }],
  });
  for (const history of [[], [{ ...paid, paidOn: "2027-01-15", books: [first!] }]]) {
    assert.equal(draftBookTerms({ ...mixed, history }).materialInstallmentsCents, null);
  }
  const foreign = { stageCode: "S9", stageId: "S9" };
  assert.equal(
    draftBookTerms({ ...mixed, sales: [second!, foreign] }).materialInstallmentsCents,
    null,
  );
});

void it("names every copy of a book, and still misses one planned twice and sold once", () => {
  const [first, second] = books;
  const twice = { ...plan, sales: [first!, second!, first!], payments: [[3000, 3001], [9000]] };
  assert.deepEqual(draftBookTerms(twice), {
    stages: ["S1", "S1", "S2"],
    materialInstallmentsCents: [3000, 3001, 9000],
    priorMaterialPayments: [],
  });
  const planned = [plan.planned[0]!, plan.planned[0]!];
  assert.equal(
    draftBookTerms({ ...twice, planned, sales: [first!] }).materialInstallmentsCents,
    null,
  );
});
