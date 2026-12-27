import assert from "node:assert/strict";
import { it } from "node:test";
import {
  renewalBooks,
  type RenewalTerms,
} from "../../src/features/contracts/contract-renewal-model.js";

const book = "00000000-0000-4000-8000-000000000005";
const current: RenewalTerms = {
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
  monthlyAmountCents: 25000,
  baseMonthlyAmountCents: 25000,
  scholarshipPct: 0,
  scholarshipAgreement: null,
  installmentCount: 12,
  dueDay: 10,
  material: {
    stageIds: [book],
    carriedBooks: [{ stageId: book, agreedPriceCents: 50000 }],
    acquisitionSemesters: [2],
    missingCount: 0,
    category: "ADULT",
    payment: "CASH",
    installmentCount: 1,
    scholarshipPct: 0,
    scholarshipAgreement: null,
    priceOverrideCents: null,
    cardFeePct: null,
  },
  offer: {
    tuitionCeilingCents: 30000,
    maximumDiscountPct: 100,
    punctualityDiscountPct: 10,
    interestRatePctMonthly: 1,
    cancellationFeePct: 20,
  },
};

void it("renews with books while the API still answers in the earlier format", () => {
  const { carriedBooks: _later, ...earlierMaterial } = current.material!;
  const earlier = { ...current, material: earlierMaterial } as RenewalTerms;
  assert.deepEqual(JSON.parse(renewalBooks(earlier, [book])), [
    { stageId: book, acquisitionSemester: null },
  ]);
  assert.deepEqual(JSON.parse(renewalBooks(current, [book])), [
    { stageId: book, acquisitionSemester: null, agreedPriceCents: 50000 },
  ]);
});
