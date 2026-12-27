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
  scholarshipPct: 0,
};
const draft = (values: Partial<Draft> = {}): Draft => ({
  cents: LIST_CENTS,
  count: 1,
  scholarshipPct: undefined,
  scholarshipAgreement: undefined,
  ...values,
});

type SaleSummary = Parameters<typeof sellingContract>[0];
const summary = (startsOn: string, endsOn: string): SaleSummary => ({
  asOf: "2026-12-15",
  contracts: [{ id: contract.id, startsOn, endsOn, schedules: [], scholarshipPct: 0 }],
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
  // An ended contract, or none, leaves today.
  assert.equal(firstDueSuggestion(contract, "2027-08-01"), "2027-08-01");
  assert.equal(firstDueSuggestion(null, "2027-08-01"), "2027-08-01");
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

void test("tells when an installment is due outside the contract", () => {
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

const row = (id: string, dates: [string, string]): SaleSummary["contracts"][number] => ({
  ...summary(...dates).contracts[0]!,
  id,
});
const chosen = (contracts: SaleSummary["contracts"]): string | undefined =>
  sellingContract({ asOf: "2026-12-15", contracts })?.id;

void test("a sale joins the contract closest to today, and none is needed", () => {
  const old = row("old", ["2024-01-01", "2024-12-31"]);
  const ended = row("ended", ["2025-12-01", "2026-12-14"]);
  const current = row("current", ["2026-01-01", "2026-12-15"]);
  const next = row("next", ["2026-12-16", "2027-12-15"]);
  const later = row("later", ["2028-01-01", "2028-12-31"]);
  assert.equal(chosen([later, next, current, ended, old]), "current");
  assert.equal(chosen([later, next, ended, old]), "next");
  assert.equal(chosen([old, ended]), "ended");
  assert.equal(chosen([]), undefined);
});
