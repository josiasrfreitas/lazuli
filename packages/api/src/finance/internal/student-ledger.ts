import { createHash } from "node:crypto";
import type { Prisma } from "@lazuli/db";
import { lastDayOf, semestersWithComing } from "@lazuli/domain/registration-semesters";
import { saoPauloDateOnly } from "@lazuli/domain";
import { holdsBack } from "@lazuli/domain/student-ledger";
import type { LedgerCharge, LedgerEnrollment, StudentLedger } from "@lazuli/validators";
import { notFound } from "../../trpc/errors.js";
import { readMaterialCardFeeRates } from "./settings.js";
import { loadSettlementItems } from "./settlement-data.js";
import { STUDENT_NOT_FOUND_MESSAGE, type FinanceDatabase } from "./shared.js";
import { ledgerCharge, termsOn } from "./student-ledger-charge.js";
import { ledgerDetails } from "./student-ledger-details.js";
import { linkedRows, type LinkedRows } from "./student-ledger-linking.js";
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
function framesOf({ registrations, contracts }: LinkedRows): Frame[] {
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

function classesOf({ stays, alone }: LinkedRows): Classes {
  const classes: Classes = new Map();
  for (const stay of stays)
    if (!alone.includes(stay))
      for (const id of stay.registrationIds) classes.set(id, [...(classes.get(id) ?? []), stay]);
  return classes;
}

type LedgerClass = LedgerEnrollment["classes"][number];
/** A class kept through a renewal starts, for the new enrollment, on its first day. */
function ledgerClass({ id, classId, name, from, to }: StayRow, start?: string): LedgerClass {
  return { id, classId, name, from: start && start > from ? start : from, to };
}

/** The day the end should be on, when its date alone does not tell it. */
function endOfDayOf(
  known: (ContractRow | RegistrationRow)[],
  end: string,
): Pick<LedgerEnrollment, "endOfDay"> {
  const day = known.find((row) => row.endsOn === end)?.endsOfDay ?? null;
  return day !== null && holdsBack(end, day) ? { endOfDay: day } : {};
}

function periodOf(
  frame: Frame,
  dues: string[],
): Pick<LedgerEnrollment, "start" | "end" | "endOfDay"> {
  const known = [frame.contract, frame.registration].filter((row) => row !== undefined);
  const agreed = (name: "startsOn" | "endsOn"): string | undefined =>
    known.map((row) => row[name]).find((day) => day !== null);
  const start = agreed("startsOn") ?? dues[0] ?? known[0]?.createdOn ?? "";
  const end = agreed("endsOn") ?? dues.at(-1) ?? start;
  return { start, end: end < start ? start : end, ...endOfDayOf(known, end) };
}

function agreementOf(
  contract?: ContractRow,
): Pick<LedgerEnrollment, "contractId" | "agreed" | "monthly" | "byTotal" | "former" | "rules"> {
  if (!contract) return { contractId: null, agreed: false, monthly: null, former: [], rules: [] };
  const monthly = contract.monthlyCents || null;
  return {
    contractId: contract.id,
    agreed: true,
    monthly,
    ...(contract.byTotal && { byTotal: true }),
    former: [],
    rules: [{ from: null, terms: termsOn(monthly, contract) }],
  };
}

type FrameParts = {
  stays: StayRow[];
  charges: LedgerCharge[];
  credits: LedgerEnrollment["credits"];
  risk: boolean;
};
function ledgerEnrollment(
  frame: Frame,
  { stays, charges, credits, risk }: FrameParts,
): LedgerEnrollment {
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
    risk,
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

/**
 * The ones on record, and the ones it goes on to that the school has not registered yet. A contract
 * nobody recorded an enrollment of has all of them worked out here.
 */
function semestersIn(
  { registrations, stays, semesters }: LedgerRows,
  enrollments: LedgerEnrollment[],
): StudentLedger["details"]["semesters"] {
  const saved = new Map(registrations.map((row) => [row.id, row.semesters]));
  const semesterOf = new Map(stays.map((stay) => [stay.id, stay.semesterId]));
  return Object.fromEntries(
    enrollments.map(({ id, start, end, endedOn, classes }) => {
      const known = saved.get(id) ?? [];
      const classSemesterIds = classes.flatMap((stay) => semesterOf.get(stay.id) ?? []);
      const all = semestersWithComing(
        { start, end: lastDayOf({ end, endedOn }), classSemesterIds },
        semesters,
      );
      const rest = known.length > 0 ? all.filter(({ recorded }) => !recorded) : all;
      return [id, [...known, ...rest.map(({ name }) => name)]];
    }),
  );
}

/** A class with no contract at all is an enrollment of its own, waiting for the agreement. */
function classOnly(stay: StayRow, risk: boolean): LedgerEnrollment {
  return {
    id: stay.id,
    classes: [ledgerClass(stay)],
    start: stay.from,
    end: stay.to ?? stay.periodEnd,
    endedOn: stay.to,
    // In the order of a saved one, so that saving it does not change the version.
    ...agreementOf(),
    risk,
    credits: [],
  };
}

/**
 * The history says each class by the name it has now. A new timetable renames the class, and that is
 * no change of the student that would keep an enrollment from being undone.
 */
function changesWithClassNames({ changes, stays }: LedgerRows): StudentLedger["changes"] {
  const names = new Map(stays.map(({ classId, name }) => [classId, name]));
  const named = (side: LedgerEnrollment | null): LedgerEnrollment | null =>
    side && {
      ...side,
      classes: side.classes.map((stay) => ({
        ...stay,
        name: names.get(stay.classId) ?? stay.name,
      })),
    };
  return changes.map((change) => ({
    ...change,
    enrollments: change.enrollments.map((pair) => ({
      ...pair,
      before: named(pair.before),
      after: named(pair.after),
    })),
  }));
}

/** The same facts have the same version, whatever the order of keys each one was saved with. */
export const versionOf = (facts: object): string =>
  createHash("sha256")
    .update(
      JSON.stringify(facts, (_key, value: Prisma.JsonValue) =>
        value !== null && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).toSorted(([left], [right]) => left.localeCompare(right)),
            )
          : value,
      ),
    )
    .digest("hex");

export function buildLedger(
  saved: LedgerRows,
  input: { studentId: string; today: string; timelines: StudentLedger["timelines"] },
): StudentLedger {
  const { studentId, today, timelines } = input;
  const rows = linkedRows(saved);
  const classes = classesOf(rows);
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
        risk: rows.risky.has(frame.id),
        credits: creditsOf(rows, frame),
        charges: charges.filter(({ enrollmentId }) => enrollmentId === frame.id),
      }),
    ),
    ...rows.alone.map((stay) => classOnly(stay, rows.risky.has(stay.id))),
  ].toSorted((left, right) =>
    left.start === right.start
      ? left.id.localeCompare(right.id)
      : left.start.localeCompare(right.start),
  );
  const unmatched = rows.charges.flatMap((row, index) => {
    const adjustments = row.adjustments.filter(({ imported }) => !imported);
    if (adjustments.length === row.adjustments.length) return [];
    const contract = row.contractId ? contracts.get(row.contractId) : undefined;
    const { cents, own } = ledgerCharge(
      { ...row, adjustments },
      { contract, enrollmentId: charges[index]!.enrollmentId, timeline: timelines[row.id]! },
    ).charge;
    return [[row.id, { cents, own }] as const];
  });
  const facts = {
    enrollments,
    charges,
    balances: Object.fromEntries(read.map(({ charge, balance }) => [charge.id, balance])),
    unlinkedClasses: rows.stays
      .filter(({ registrationIds }) => registrationIds.length === 0)
      .map((stay) => ledgerClass(stay)),
    pending: rows.pending,
    changes: changesWithClassNames(rows),
  };
  return {
    studentId,
    today,
    // Only what a save can overwrite: a new class or payment method is no conflict.
    version: versionOf(facts),
    ...facts,
    timelines,
    details: {
      ...ledgerDetails(rows, new Map(rows.contracts.map((row) => [row.id, enrollmentIdOf(row)]))),
      semesters: semestersIn(rows, enrollments),
      ...(unmatched.length > 0 && { unmatched: Object.fromEntries(unmatched) }),
    },
    classes: rows.classes,
    semesters: rows.semesters,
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

/** Each student exactly as their own page reads them, with all the charges or only the asked ones. */
export async function readStudentLedgers(
  database: LedgerDatabase,
  input: { studentIds: readonly string[]; now: Date; chargeIds?: readonly string[] },
): Promise<StudentLedger[]> {
  const today = saoPauloDateOnly(input.now);
  const rows = await loadLedgerRowsOf(database, {
    studentIds: input.studentIds,
    chargeIds: input.chargeIds,
    today,
  });
  const timelines = await timelinesOf(
    database,
    rows.map(({ ledger }) => ledger),
  );
  return rows.map(({ studentId, ledger }) => {
    const own = ledger.charges.map(({ id }) => [id, timelines[id]!] as const);
    return buildLedger(ledger, { studentId, today, timelines: Object.fromEntries(own) });
  });
}
