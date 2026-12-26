import assert from "node:assert/strict";
import { test } from "node:test";
import { addContractMaterialInputSchema } from "@lazuli/validators";
import {
  firstDueSuggestion,
  plannedFor,
  saleCents,
  saleFitsContract,
  saleLines,
  saleTerms,
  sellingContract,
  type SaleContract,
} from "../../src/features/students/profile/sell-book-model.js";

type Sale = Parameters<typeof saleTerms>[1];
type Draft = Parameters<typeof saleTerms>[0];

const LIST_CENTS = 73_440;
const price = { cashCents: LIST_CENTS, version: "a".repeat(64) };
const prices: Sale["prices"] = { adult: price, child: price, cardFeeRates: {} };
const stage: Sale["stage"] = {
  id: "22222222-2222-4222-8222-222222222222",
  internalCode: "C2",
  name: "Connect 2",
  sequence: 2,
  trackId: "55555555-5555-4555-8555-555555555555",
  track: { ageGroup: "ADULT", name: "Connect", productLine: { name: "Connect" } },
};
const contract: SaleContract = {
  id: "33333333-3333-4333-8333-333333333333",
  startsOn: "2026-06-10",
  endsOn: "2027-06-09",
  firstDueDate: "2026-06-30",
};
const draft = (values: Partial<Draft> = {}): Draft => ({
  cents: LIST_CENTS,
  count: 1,
  scholarshipPct: undefined,
  scholarshipAgreement: undefined,
  ...values,
});

const summary = (startsOn: string, endsOn: string): Parameters<typeof sellingContract>[0] => ({
  asOf: "2026-12-15",
  contracts: [{ id: contract.id, startsOn, endsOn, schedules: [] }],
});
const fits = (count: number): boolean =>
  saleFitsContract(saleTerms(draft({ count }), { stage, prices }), {
    contract,
    firstDueDate: "2026-12-30",
  });

void test("the first due date follows the monthly day and stays inside the contract", () => {
  assert.equal(firstDueSuggestion(contract, "2026-12-15"), "2026-12-30");
  assert.equal(firstDueSuggestion(contract, "2026-12-30"), "2026-12-30");
  assert.equal(firstDueSuggestion(contract, "2027-02-01"), "2027-02-28");
  // Past the last monthly due date there is nothing to follow: today.
  assert.equal(firstDueSuggestion(contract, "2027-06-05"), "2027-06-05");
  assert.equal(
    firstDueSuggestion({ ...contract, firstDueDate: null }, "2026-05-01"),
    contract.startsOn,
  );
});

void test("a sale is accepted by the server schema and never carries how it was paid", () => {
  const material = saleTerms(draft({ count: 3 }), { stage, prices });
  assert.equal(material.receivedMethod, undefined);
  assert.equal(material.priceOverrideCents, undefined);
  const parsed = addContractMaterialInputSchema.safeParse({
    commandId: "44444444-4444-4444-8444-444444444444",
    contractId: contract.id,
    firstDueDate: "2026-12-30",
    material,
  });
  assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
});

void test("an agreed price is sent even when it equals the list, as the server requires", () => {
  const terms = saleTerms(draft(), { stage, prices, agreed: true });
  assert.equal(terms.priceOverrideCents, LIST_CENTS);
  assert.equal(saleCents(50_000, { agreed: LIST_CENTS, stage, prices }), LIST_CENTS);
  assert.equal(saleCents(50_000, { agreed: null, stage, prices }), 50_000);
  assert.equal(saleCents(null, { agreed: null, stage, prices }), LIST_CENTS);
});

void test("installments split the nominal value to the cent, one month apart", () => {
  const terms = saleTerms(draft({ cents: 10_000, count: 3 }), { stage, prices });
  const lines = saleLines(terms, { prices, firstDueDate: "2026-12-30" });
  assert.equal(terms.priceOverrideCents, 10_000);
  assert.deepEqual(
    lines.map(({ dueDate }) => dueDate),
    ["2026-12-30", "2027-01-30", "2027-02-28"],
  );
  assert.equal(
    lines.reduce((sum, { cents }) => sum + cents, 0),
    10_000,
  );
});

void test("a full scholarship leaves nothing to charge", () => {
  const terms = saleTerms(draft({ scholarshipPct: 100, scholarshipAgreement: "Acordo" }), {
    stage,
    prices,
  });
  assert.deepEqual(saleLines(terms, { prices, firstDueDate: "2026-12-30" }), []);
});

void test("every installment must be due within the contract", () => {
  assert.equal(fits(6), true);
  assert.equal(fits(7), false);
});

void test("a sale fills the promised book, else the open slot of the same contract", () => {
  type Planned = Parameters<typeof plannedFor>[0][number];
  const book = (values: Partial<Planned>): Planned => ({
    contractId: contract.id,
    semester: 1,
    stageId: null,
    name: null,
    acquisitionSemester: null,
    agreedPriceCents: null,
    ...values,
  });
  const open = book({ semester: 1 });
  const promised = book({ semester: 2, stageId: stage.id });
  const choice = { contractId: contract.id, stageId: stage.id };
  assert.equal(plannedFor([open, promised], choice), promised);
  assert.equal(plannedFor([open], choice), open);
  assert.equal(plannedFor([book({ contractId: "other" })], choice), undefined);
});

void test("only a contract in force today can sell a book", () => {
  assert.equal(sellingContract(summary("2026-01-01", "2026-12-15"))?.id, contract.id);
  assert.equal(sellingContract(summary("2026-12-16", "2027-12-15")), null);
  assert.equal(sellingContract(summary("2025-12-01", "2026-12-14")), null);
});

void test("a finished contract proposes a first due date inside its own term", () => {
  const finished = { ...contract, startsOn: "2025-06-10", endsOn: "2026-06-09" };
  const today = "2026-12-26";
  // The last monthly due date of the term, on the tuition's day.
  assert.equal(
    firstDueSuggestion({ ...finished, firstDueDate: "2025-06-20" }, today),
    "2026-05-20",
  );
  // Without tuition to follow, or with none of its dates inside the term, the last day.
  assert.equal(firstDueSuggestion({ ...finished, firstDueDate: null }, today), "2026-06-09");
  assert.equal(
    firstDueSuggestion({ ...finished, firstDueDate: "2026-07-20" }, today),
    "2026-06-09",
  );
});
