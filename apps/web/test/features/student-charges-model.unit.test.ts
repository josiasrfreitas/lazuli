import assert from "node:assert/strict";
import { it } from "node:test";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import {
  chargeErrors,
  draftFromRows,
  installmentsText,
  payerFromRecord,
} from "../../src/features/students/profile/charge-form-model.js";
import { chargeEdit, chargeRemoval } from "../../src/features/students/profile/charge-rules.js";
import { plausibleDate, readDate } from "../../src/features/students/profile/date-field.js";
import type { StudentProfile } from "../../src/features/students/profile/logic.js";
import {
  contractOn,
  selectContract,
  studentContracts,
} from "../../src/features/students/profile/student-contracts-model.js";

type Row = Parameters<typeof chargeEdit>[0];
type Payer = Parameters<typeof payerFromRecord>[1]["payers"][number];
type Periods = Parameters<typeof studentContracts>[0];

const ended = {
  id: "ended",
  startsOn: "2025-08-01",
  endsOn: "2026-07-31",
  status: "ENDED" as const,
  orderIds: [],
};
const current = {
  id: "current",
  startsOn: "2026-08-01",
  endsOn: "2027-07-31",
  status: "CURRENT" as const,
  orderIds: [],
};
function period(key: string, contracts: Periods[number]["contracts"]): Periods[number] {
  return {
    key,
    periodId: key,
    name: key,
    startDate: "2026-01-01",
    endDate: "2026-06-30",
    current: false,
    classes: [{ enrollmentId: key, classId: key, className: `Turma ${key}`, stage: null }],
    contracts,
  };
}
const contracts = studentContracts([
  period("2025.2", [ended]),
  period("2026.1", [ended]),
  period("2026.2", [current]),
]);

void it("names each contract once, newest first, with the classes it covers", () => {
  assert.deepEqual(
    contracts.map(({ id, classes }) => [id, classes]),
    [
      ["current", ["Turma 2026.2"]],
      ["ended", ["Turma 2025.2", "Turma 2026.1"]],
    ],
  );
});

void it("shows every charge by default and still knows which contract to edit", () => {
  const { chosen, focus } = selectContract(contracts, null);
  assert.equal(chosen, null);
  assert.equal(focus?.id, "current");
  assert.equal(selectContract(contracts, "ended").focus?.id, "ended");
  assert.deepEqual(selectContract([], null), { chosen: null, focus: null });
  assert.equal(contractOn(contracts, "2026-07-31")?.id, "ended");
  assert.equal(contractOn(contracts, "2028-01-01"), null);
});

const charge: FinanceInstallmentRow = {
  installmentId: "i",
  orderId: "o",
  origin: "TUITION",
  chargeSource: "CONTRACT",
  sequenceNumber: 1,
  scheduleTotal: 1,
  payer: { id: "p", name: "Marina Alves" },
  beneficiaries: [],
  dueDate: "2026-09-05",
  originalAmountCents: 25_000,
  expectedAmountCents: 25_000,
  paidAmountCents: 0,
  collectibleBalanceCents: 25_000,
  onTimeAmountCents: null,
  status: "UPCOMING",
  overdueDays: 0,
};

void it("sends each kind of charge to the command that can change it", () => {
  const own = { kind: "order" as const };
  const loose: { contractId?: string } = {};
  assert.deepEqual(chargeEdit(charge, "c"), { kind: "installment", contractId: "c" });
  assert.deepEqual(chargeEdit({ ...charge, origin: "ENROLLMENT_FEE" }, "c"), {
    kind: "fee",
    contractId: "c",
  });
  assert.deepEqual(chargeEdit({ ...charge, origin: "OTHER", chargeSource: "LINKED" }, "c"), own);
  assert.deepEqual(
    chargeEdit({ ...charge, origin: "OTHER", chargeSource: "STANDALONE" }, loose.contractId),
    own,
  );
  const book = { ...charge, origin: "MATERIAL" as const };
  assert.equal(chargeEdit(book, "c"), null);
  assert.deepEqual(chargeRemoval(book, "c"), { kind: "book" });
  // Sold without a contract: cancelled as a whole, never edited.
  const sold = { ...book, chargeSource: "STANDALONE" as const, material: { name: "Livro Um" } };
  assert.equal(chargeEdit(sold as Row, loose.contractId), null);
  assert.deepEqual(chargeRemoval(sold as Row, loose.contractId), own);
});

void it("offers no change to paid charges, and no removal once money came in", () => {
  const settled = { ...charge, paidAmountCents: 25_000, collectibleBalanceCents: 0 };
  assert.equal(chargeEdit(settled, "c"), null);
  assert.equal(chargeRemoval(settled, "c"), null);
  const partial = { ...charge, paidAmountCents: 5000, collectibleBalanceCents: 20_000 };
  assert.deepEqual(chargeEdit(partial, "c"), { kind: "installment", contractId: "c" });
  assert.equal(chargeRemoval(partial, "c"), null);
  const settlement = { ...charge, terminationRole: "SETTLEMENT" as const };
  assert.equal(chargeEdit(settlement, "c"), null);
});

void it("edits a charge as a whole and says how the total splits", () => {
  const rows = [2, 1].map((sequenceNumber) => ({
    ...charge,
    sequenceNumber,
    scheduleTotal: 2,
    dueDate: `2026-0${sequenceNumber}-05`,
    description: "Prova internacional",
  }));
  const draft = draftFromRows(rows);
  assert.deepEqual(draft, {
    description: "Prova internacional",
    cents: 50_000,
    count: 2,
    firstDueDate: "2026-01-05",
  });
  assert.equal(installmentsText(draft).replaceAll("\u00A0", " "), "2 parcelas de R$ 250,00");
  assert.deepEqual(Object.keys(chargeErrors({ ...draft, description: " " }, "OTHER")), [
    "description",
  ]);
  assert.deepEqual(chargeErrors({ ...draft, description: "" }, "ENROLLMENT_FEE"), {});
});

void it("proposes the guardian as payer, reusing the one already registered", () => {
  const profile = {
    contact: { fullName: "Caio Alves", documentType: null, documentNumber: null },
    guardian: {
      fullName: "Marina Alves",
      documentType: "CPF",
      documentNumber: "111.444.777-35",
      phone: "11999990000",
      email: null,
    },
  } as object as StudentProfile;
  assert.deepEqual(payerFromRecord(profile, { payers: [] }), {
    mode: "create",
    name: "Marina Alves",
    documentType: "CPF",
    documentNumber: "111.444.777-35",
    phone: "11999990000",
  });
  const known = { id: "p", name: "Marina A.", document: "11144477735" };
  assert.deepEqual(payerFromRecord(profile, { payers: [known as Payer] }), {
    mode: "existing",
    payerId: "p",
    name: "Marina A.",
  });
  const undocumented = {
    ...profile,
    guardian: { ...profile.guardian!, documentType: null, documentNumber: null },
  };
  assert.equal(payerFromRecord(undocumented, { payers: [] }), null);
  assert.equal(
    payerFromRecord(undocumented, { payers: [], typed: "111.444.777-35" })?.name,
    "Marina Alves",
  );
  assert.equal(payerFromRecord({ ...profile, guardian: null }, { payers: [] }), null);
});

void it("reads short dates and doubts a year nobody would bill for", () => {
  assert.equal(readDate("30/08", "2026-01-05"), "2026-08-30");
  assert.equal(readDate("30/08/26", "2026-01-05"), "2026-08-30");
  assert.equal(readDate("31/02/2026", "2026-01-05"), null);
  assert.equal(plausibleDate("2302-08-20", "2026-01-05"), false);
  assert.equal(plausibleDate("2027-08-20", "2026-01-05"), true);
});
