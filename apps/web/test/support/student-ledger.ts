import { NOTHING_SETTLED, NO_TERMS, type Charge } from "@lazuli/domain/student-ledger";
import type { StudentLedger } from "@lazuli/validators";

/** An invented student: one enrollment, with a charge for each case the finance page has to tell. */
export const TODAY = "2026-12-26";
export const STUDENT = "00000000-0000-4000-8000-000000000001";
export const ENROLLMENT = "00000000-0000-4000-8000-000000000002";
export const chargeId = (index: number): string =>
  `00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`;

/** Anything the charge has of its own goes with its date. */
type Dated = Partial<Charge> & Pick<Charge, "due">;
export function tuition(index: number, patch: Dated): Charge {
  return {
    id: chargeId(index),
    kind: "TUITION",
    description: "",
    enrollmentId: ENROLLMENT,
    cents: 25_000,
    own: {},
    credits: [],
    receipts: [],
    settled: null,
    canceled: false,
    past: false,
    extended: null,
    ...patch,
  };
}

export function paid(index: number, { due, excess = 0 }: { due: string; excess?: number }): Charge {
  const receipt = {
    id: `00000000-0000-4000-8000-0000000002${String(index).padStart(2, "0")}`,
    on: due,
    cents: 22_500 + excess,
    method: "PIX",
  };
  return tuition(index, {
    due,
    receipts: [receipt],
    settled: { ...NOTHING_SETTLED, punctual: 2500, excess },
  });
}

/** Late since November, one ahead in January and another in February. */
export const OPEN = [
  tuition(1, { due: "2026-11-26" }),
  tuition(2, { due: "2027-01-11" }),
  tuition(3, { due: "2027-02-10" }),
];

export function studentLedger(
  charges: Charge[] = OPEN,
  patch: Partial<StudentLedger> = {},
): StudentLedger {
  return {
    studentId: STUDENT,
    today: TODAY,
    version: "one",
    enrollments: [
      {
        id: ENROLLMENT,
        contractId: ENROLLMENT,
        classes: [],
        agreed: true,
        start: "2026-08-10",
        end: "2027-08-10",
        endedOn: null,
        monthly: 25_000,
        former: [],
        rules: [
          { from: null, terms: { ...NO_TERMS, lateFee: 500, interest: 250, punctuality: 2500 } },
        ],
        risk: false,
        credits: [],
      },
    ],
    charges: charges as StudentLedger["charges"],
    balances: {},
    timelines: {},
    cardFees: {},
    unlinkedClasses: [],
    pending: [],
    details: {
      payer: null,
      status: "ACTIVE",
      semesters: { [ENROLLMENT]: ["2026.2"] },
      openStays: {},
      returnsTo: {},
      endedElsewhere: [],
      contracts: {},
      order: {},
      payments: {},
      planned: {},
      places: {},
      sales: {},
      chargePayers: {},
      soldBooks: [],
      agreements: [],
      renegotiations: [],
    },
    changes: [],
    classes: [],
    semesters: [],
    methods: [{ code: "PIX", name: "Pix", credit: false }],
    ...patch,
  };
}
