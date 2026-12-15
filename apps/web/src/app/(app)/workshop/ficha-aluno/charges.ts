import type { FinanceInstallmentRow } from "@lazuli/validators";
import { studentFor, type Scenario } from "./model";

/** `proof` is the one field today's row does not carry yet. */
export type Charge = FinanceInstallmentRow & { id: string; proof: boolean; contractId: string };
export type BookGroup = {
  id: string;
  name: string;
  inUse: boolean;
  /** Agreed in the contract before receivables were mandatory: no charge exists yet. */
  planned?: { cents: number; semester: string };
  rows: Charge[];
};

const STUDENT_ID = "00000000-0000-4000-8000-000000000001";
const TUITION_CENTS = 22_000;
const TUITION_COUNT = 12;
const MONTHS = 12;
const FIRST_MONTH_INDEX = 9;
const FIRST_YEAR = 2026;
let serial = 0;

function charge(
  scenario: Scenario,
  values: Pick<Charge, "origin" | "dueDate" | "sequenceNumber" | "scheduleTotal" | "status"> & {
    cents: number;
    book?: string;
    proof?: boolean;
    paidOn?: string;
    overdueDays?: number;
  },
): Charge {
  serial += 1;
  const id = `00000000-0000-4000-8000-${String(serial).padStart(12, "0")}`;
  const student = studentFor(scenario);
  const paid = values.status === "PAID";
  return {
    id,
    contractId: "contract-1",
    installmentId: id,
    orderId: "00000000-0000-4000-8000-000000000002",
    origin: values.origin,
    ...(values.book && {
      material: { name: values.book, payment: "CASH", installmentCount: values.scheduleTotal },
    }),
    sequenceNumber: values.sequenceNumber,
    scheduleTotal: values.scheduleTotal,
    payer: { id: STUDENT_ID, name: student.payer },
    beneficiaries: [{ studentId: STUDENT_ID, fullName: student.fullName }],
    dueDate: values.dueDate,
    paidOn: paid ? (values.paidOn ?? values.dueDate) : null,
    paymentMethodNames: paid ? ["Pix"] : [],
    originalAmountCents: values.cents,
    expectedAmountCents: values.cents,
    paidAmountCents: paid ? values.cents : 0,
    collectibleBalanceCents: paid ? 0 : values.cents,
    onTimeAmountCents: null,
    status: values.status,
    overdueDays: values.overdueDays ?? 0,
    proof: values.proof ?? false,
  };
}

function tuition(scenario: Scenario): Charge[] {
  const paidUntil = { recente: 0, inadimplente: 1 }[scenario as string] ?? 3;
  const overdueUntil = scenario === "inadimplente" ? 3 : 0;
  const overdueDays = [0, 35, 5];
  const rows = Array.from({ length: TUITION_COUNT }, (_, index) => {
    const shift = scenario === "recente" ? 3 : 0;
    const month = FIRST_MONTH_INDEX + index + shift;
    const sequence = index + 1;
    const year = FIRST_YEAR + Math.floor(month / MONTHS);
    let status: Charge["status"] = "UPCOMING";
    if (sequence <= paidUntil) status = "PAID";
    else if (sequence <= overdueUntil) status = "OVERDUE";
    return charge(scenario, {
      origin: "TUITION",
      dueDate: `${year}-${String((month % MONTHS) + 1).padStart(2, "0")}-10`,
      sequenceNumber: sequence,
      scheduleTotal: TUITION_COUNT,
      cents: TUITION_CENTS,
      status,
      // The last paid installment still misses its proof.
      proof: status === "PAID" && sequence < paidUntil,
      overdueDays: status === "OVERDUE" ? (overdueDays[index] ?? 0) : 0,
    });
  });
  const order = { OVERDUE: 0, DUE_THIS_MONTH: 1, UPCOMING: 1, PAID: 2, WAIVED: 2 };
  return rows.toSorted((left, right) => order[left.status] - order[right.status]);
}

/** Second contract: six installments paid by someone else. */
function secondContract(scenario: Scenario): Charge[] {
  return [
    ["2026-12-15", "DUE_THIS_MONTH"],
    ["2027-01-15", "UPCOMING"],
    ["2027-02-15", "UPCOMING"],
    ["2027-03-15", "UPCOMING"],
    ["2027-04-15", "UPCOMING"],
    ["2026-11-15", "PAID"],
  ].map(([dueDate = "", status], index, rows) => ({
    ...charge(scenario, {
      origin: "TUITION",
      dueDate,
      sequenceNumber: status === "PAID" ? 1 : index + 2,
      scheduleTotal: rows.length,
      cents: 34_000,
      status: status as Charge["status"],
      proof: true,
    }),
    contractId: "contract-2",
  }));
}

type BookLine = {
  due: string;
  cents: number;
  status: Charge["status"];
  proof?: boolean;
  late?: number;
};
function book(scenario: Scenario, name: string, lines: BookLine[]): BookGroup {
  return {
    id: name,
    name,
    inUse: name === "Connect 2",
    rows: lines.map((line, index) =>
      charge(scenario, {
        origin: "MATERIAL",
        book: name,
        dueDate: line.due,
        sequenceNumber: index + 1,
        scheduleTotal: lines.length,
        cents: line.cents,
        status: line.status,
        proof: line.proof ?? false,
        overdueDays: line.late ?? 0,
      }),
    ),
  };
}

function books(scenario: Scenario): BookGroup[] {
  if (scenario === "recente")
    return [
      book(scenario, "Connect 2", [{ due: "2027-01-10", cents: 42_000, status: "UPCOMING" }]),
    ];
  if (scenario === "inadimplente")
    return [
      book(scenario, "Connect 2", [
        { due: "2026-11-25", cents: 42_000, status: "OVERDUE", late: 20 },
      ]),
    ];
  const planned: BookGroup = {
    id: "Connect 4",
    name: "Connect 4",
    inUse: false,
    planned: { cents: 42_000, semester: "2027.2" },
    rows: [],
  };
  return [
    ...(scenario === "varios" ? [planned] : []),
    book(scenario, "Connect 3", [
      { due: "2026-12-05", cents: 14_000, status: "PAID" },
      { due: "2027-01-10", cents: 14_000, status: "UPCOMING" },
      { due: "2027-02-10", cents: 14_000, status: "UPCOMING" },
    ]),
    book(scenario, "Connect 2", [
      { due: "2026-10-05", cents: 42_000, status: "PAID", proof: true },
    ]),
    ...(scenario === "varios"
      ? ["Connect 1", "Essentials 2"].map((name) =>
          book(scenario, name, [{ due: "2026-03-05", cents: 39_000, status: "PAID", proof: true }]),
        )
      : []),
  ];
}

export type Charges = { tuition: Charge[]; books: BookGroup[] };
export function chargesFor(scenario: Scenario): Charges {
  if (scenario === "sem-contrato") return { tuition: [], books: [] };
  if (scenario === "varios")
    return {
      tuition: [...secondContract(scenario), ...tuition(scenario)].toSorted(
        (left, right) =>
          Number(left.status === "PAID") - Number(right.status === "PAID") ||
          left.dueDate.localeCompare(right.dueDate),
      ),
      books: books(scenario),
    };
  return { tuition: tuition(scenario), books: books(scenario) };
}

/** The server lists only overdue installments with a collectible balance for negotiation. */
export function negotiable(row: Charge): boolean {
  return row.status === "OVERDUE" && row.collectibleBalanceCents > 0;
}
export function openRows(rows: Charge[]): Charge[] {
  return rows
    .filter((row) => row.collectibleBalanceCents > 0)
    .toSorted((left, right) => left.dueDate.localeCompare(right.dueDate));
}
export function sum(
  rows: Charge[],
  key: "originalAmountCents" | "paidAmountCents" | "collectibleBalanceCents",
): number {
  return rows.reduce((total, row) => total + row[key], 0);
}

/** A sale from the record: receivables only, never a payment. */
export function soldBook(
  scenario: Scenario,
  sale: { name: string; cents: number; count: number; firstDue: string },
): BookGroup {
  const base = Math.floor(sale.cents / sale.count);
  const [year = FIRST_YEAR, month = 1, day = 1] = sale.firstDue.split("-").map(Number);
  return book(
    scenario,
    sale.name,
    Array.from({ length: sale.count }, (_, index) => {
      const last = new Date(Date.UTC(year, month + index, 0)).getUTCDate();
      const due = new Date(Date.UTC(year, month - 1 + index, Math.min(day, last)));
      return {
        due: due.toISOString().slice(0, 10),
        cents: index === 0 ? sale.cents - base * (sale.count - 1) : base,
        status: "UPCOMING" as const,
      };
    }),
  );
}
