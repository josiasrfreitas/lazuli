import { currentTerms, receivedOf } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";
import type { ContractOnRecord } from "../../src/features/students/finance/sheet-fix.js";

type Terms = ContractOnRecord["terms"];
/** The contract as the server tells it, for the first enrollment of this ledger. */
export function contractOf(
  { enrollments, charges }: StudentLedger,
  patch: Partial<Terms> = {},
): ContractOnRecord {
  const [enrollment] = enrollments;
  const { monthly, end } = enrollment!;
  const { discount, lateFee } = currentTerms(enrollment!);
  const rows = charges
    .filter(({ kind }) => kind === "TUITION")
    .map((row, index) => ({
      installmentId: row.id,
      orderId: "00000000-0000-4000-8000-000000000009",
      sequenceNumber: index + 1,
      dueDate: row.due,
      amountCents: row.cents,
      nominalCents: row.cents,
      openPrincipalCents: row.settled ? 0 : row.cents - (discount ?? 0),
      chargesCents: 0,
      paidCents: receivedOf(row),
      waived: row.canceled,
      kept: null,
    }));
  return {
    source: {
      rows: rows as object as ContractOnRecord["source"]["rows"],
      orderId: "00000000-0000-4000-8000-000000000009",
      dueDay: 10,
      endsOn: end,
      fixedDiscountCents: discount ?? 0,
    },
    terms: {
      baseMonthlyAmountCents: monthly,
      scholarshipPct: 0,
      monthlyAmountCents: monthly,
      punctualityDiscountPct: 10,
      interestRatePctMonthly: 1,
      fixedLateFeeCents: lateFee ?? 0,
      fixedDiscountCents: discount,
      pricedByTotal: false,
      cancellationFeePct: 30,
      tuitionCeilingCents: 20_000,
      maximumDiscountPct: 20,
      standardPunctualityDiscountPct: 10,
      scholarshipAgreement: null,
      ...patch,
    } as Terms,
  };
}
