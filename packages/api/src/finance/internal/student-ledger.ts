import { createHash } from "node:crypto";
import { linkClasses, saoPauloDateOnly } from "@lazuli/domain";
import type { LedgerCharge, LedgerEnrollment, StudentLedger } from "@lazuli/validators";
import { notFound } from "../../trpc/errors.js";
import type { JsonValue } from "../../catalog/definition.js";
import { readMaterialCardFeeRates } from "./settings.js";
import { loadSettlementItems } from "./settlement-data.js";
import { STUDENT_NOT_FOUND_MESSAGE, type FinanceDatabase } from "./shared.js";
import { ledgerCharge, termsOn } from "./student-ledger-charge.js";
import { ledgerDetails } from "./student-ledger-details.js";
import { chargeTimeline } from "./student-ledger-timeline.js";
import {
  loadLedgerRows,
  loadLedgerRowsOf,
  type ContractRow,
  type LedgerRows,
  type RegistrationRow,
  type StayRow,
} from "./student-ledger-query.js";

type Classes = Map<string, StayRow[]>;
type Frame = {
  id: string;
  registration: RegistrationRow | undefined;
  contract: ContractRow | undefined;
};

/** The contract's own id stands for an enrollment nobody saved yet, and stays once it is saved. */
const enrollmentIdOf = (contract: ContractRow): string => contract.registrationId ?? contract.id;

/** The registrations on record, then the contracts that still have none. */
function framesOf({ registrations, contracts }: LedgerRows): Frame[] {
  return [
    ...registrations.map((registration) => ({
      id: registration.id,
      registration,
      contract: contracts.find((row) => row.registrationId === registration.id),
    })),
    ...contracts
      .filter((row) => row.registrationId === null)
      .map((contract) => ({ id: contract.id, registration: undefined, contract })),
  ];
}

/** Classes by enrollment. One without any link follows the terms of the contracts around it. */
function placeClasses(rows: LedgerRows): {
  classes: Classes;
  alone: StayRow[];
  unlinked: StayRow[];
} {
  const classes: Classes = new Map();
  const place = (id: string, stay: StayRow): void => {
    classes.set(id, [...(classes.get(id) ?? []), stay]);
  };
  const loose: StayRow[] = [];
  for (const stay of rows.stays) {
    for (const id of stay.registrationIds) place(id, stay);
    if (stay.registrationIds.length === 0) loose.push(stay);
  }
  const terms = rows.contracts.flatMap((row) => {
    const end = row.endedOn ?? row.endsOn;
    return row.startsOn && end ? [{ id: enrollmentIdOf(row), start: row.startsOn, end }] : [];
  });
  const links = linkClasses({
    contracts: terms,
    stays: loose.map(({ id, from, to, periodEnd }) => ({ id, from, to: to ?? periodEnd })),
  });
  const alone: StayRow[] = [];
  const unlinked: StayRow[] = [];
  for (const [index, { contractIds, reason }] of links.entries()) {
    const stay = loose[index]!;
    for (const id of contractIds) place(id, stay);
    if (reason === "NO_CONTRACT") alone.push(stay);
    if (reason === "SIMULTANEOUS_CONTRACTS") unlinked.push(stay);
  }
  return { classes, alone, unlinked };
}

type LedgerClass = LedgerEnrollment["classes"][number];
/** A class kept through a renewal starts, for the new enrollment, on its first day. */
function ledgerClass({ id, classId, name, from, to }: StayRow, start?: string): LedgerClass {
  return { id, classId, name, from: start && start > from ? start : from, to };
}

function periodOf(frame: Frame, dues: string[]): { start: string; end: string } {
  const known = [frame.contract, frame.registration].filter((row) => row !== undefined);
  const agreed = (name: "startsOn" | "endsOn"): string | undefined =>
    known.map((row) => row[name]).find((day) => day !== null);
  const start = agreed("startsOn") ?? dues[0] ?? known[0]?.createdOn ?? "";
  const end = agreed("endsOn") ?? dues.at(-1) ?? start;
  return { start, end: end < start ? start : end };
}

function agreementOf(
  contract: ContractRow | undefined,
): Pick<LedgerEnrollment, "contractId" | "agreed" | "monthly" | "former" | "rules"> {
  if (!contract) return { contractId: null, agreed: false, monthly: null, former: [], rules: [] };
  const monthly = contract.monthlyCents || null;
  return {
    contractId: contract.id,
    agreed: true,
    monthly,
    former: [],
    rules: [{ from: null, terms: termsOn(monthly, contract) }],
  };
}

type FrameParts = {
  stays: StayRow[];
  charges: LedgerCharge[];
  credits: LedgerEnrollment["credits"];
};
function ledgerEnrollment(frame: Frame, { stays, charges, credits }: FrameParts): LedgerEnrollment {
  const { registration, contract } = frame;
  const period = periodOf(
    frame,
    charges.map(({ due }) => due),
  );
  return {
    id: frame.id,
    classes: stays.map((stay) => ledgerClass(stay, period.start)),
    ...period,
    endedOn: contract?.endedOn ?? registration?.endedOn ?? null,
    ...agreementOf(contract),
    risk: registration?.risk ?? false,
    credits,
  };
}

/** What a receipt left with the enrollment, apart from what it left with no destination at all. */
function creditsOf({ holdings }: LedgerRows, frame: Frame): LedgerEnrollment["credits"] {
  return holdings
    .filter(
      (row) =>
        (row.registrationId !== null && row.registrationId === frame.registration?.id) ||
        (row.contractId !== null && row.contractId === frame.contract?.id),
    )
    .map(({ from, cents }) => ({ from, cents }))
    .toSorted((left, right) => left.from.localeCompare(right.from));
}

/** A class with no contract at all is an enrollment of its own, waiting for the agreement. */
function classOnly(stay: StayRow): LedgerEnrollment {
  return {
    id: stay.id,
    contractId: null,
    classes: [ledgerClass(stay)],
    agreed: false,
    start: stay.from,
    end: stay.to ?? stay.periodEnd,
    endedOn: stay.to,
    monthly: null,
    former: [],
    rules: [],
    risk: false,
    credits: [],
  };
}

/** The same facts have the same version, whatever the order of keys each one was saved with. */
export const versionOf = (facts: object): string =>
  createHash("sha256")
    .update(
      JSON.stringify(facts, (_key, value: JsonValue) =>
        value !== null && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).toSorted(([left], [right]) => left.localeCompare(right)),
            )
          : value,
      ),
    )
    .digest("hex");

export function buildLedger(
  rows: LedgerRows,
  input: { studentId: string; today: string; timelines: StudentLedger["timelines"] },
): StudentLedger {
  const { studentId, today, timelines } = input;
  const { classes, alone, unlinked } = placeClasses(rows);
  const contracts = new Map(rows.contracts.map((row) => [row.id, row]));
  const read = rows.charges.map((row) => {
    const contract = row.contractId ? contracts.get(row.contractId) : undefined;
    const enrollmentId = contract ? enrollmentIdOf(contract) : row.registrationId;
    return ledgerCharge(row, { contract, enrollmentId, timeline: timelines[row.id]! });
  });
  const charges = read.map(({ charge }) => charge);
  const enrollments = [
    ...framesOf(rows).map((frame) =>
      ledgerEnrollment(frame, {
        stays: classes.get(frame.id) ?? [],
        credits: creditsOf(rows, frame),
        charges: charges.filter(({ enrollmentId }) => enrollmentId === frame.id),
      }),
    ),
    ...alone.map((stay) => classOnly(stay)),
  ].toSorted((left, right) =>
    left.start === right.start
      ? left.id.localeCompare(right.id)
      : left.start.localeCompare(right.start),
  );
  const facts = {
    enrollments,
    charges,
    balances: Object.fromEntries(read.map(({ charge, balance }) => [charge.id, balance])),
    unlinkedClasses: unlinked.map((stay) => ledgerClass(stay)),
    changes: rows.changes,
  };
  return {
    studentId,
    today,
    // Only what a save can overwrite: a new class or payment method is no conflict.
    version: versionOf(facts),
    ...facts,
    timelines,
    details: ledgerDetails(
      rows,
      new Map(rows.contracts.map((row) => [row.id, enrollmentIdOf(row)])),
    ),
    classes: rows.classes,
    methods: rows.methods,
    cardFees: rows.cardRates
      ? readMaterialCardFeeRates(rows.cardRates.byTimes, rows.cardRates.pct)
      : {},
  };
}

type LedgerDatabase = Pick<FinanceDatabase, "$queryRaw" | "installment">;

/** The dated facts of every charge read, which is what the server charges from. */
async function timelinesOf(
  database: LedgerDatabase,
  ledgers: readonly LedgerRows[],
): Promise<StudentLedger["timelines"]> {
  const items = await loadSettlementItems(
    database,
    ledgers.flatMap(({ charges }) => charges.map(({ id }) => id)),
  );
  return Object.fromEntries(items.map((item) => [item.id, chargeTimeline(item)]));
}

export async function readStudentLedger(
  database: LedgerDatabase,
  input: { studentId: string; now: Date },
): Promise<StudentLedger> {
  const { studentId } = input;
  const today = saoPauloDateOnly(input.now);
  const rows = await loadLedgerRows(database, { studentId, today });
  if (!rows) throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  return buildLedger(rows, { studentId, today, timelines: await timelinesOf(database, [rows]) });
}

/** Each student exactly as their own page reads them. */
export async function readStudentLedgers(
  database: LedgerDatabase,
  input: { studentIds: readonly string[]; now: Date },
): Promise<StudentLedger[]> {
  const today = saoPauloDateOnly(input.now);
  const rows = await loadLedgerRowsOf(database, { studentIds: input.studentIds, today });
  const timelines = await timelinesOf(
    database,
    rows.map(({ ledger }) => ledger),
  );
  return rows.map(({ studentId, ledger }) => buildLedger(ledger, { studentId, today, timelines }));
}
