import { TRPCError } from "@trpc/server";
import { settleRegistrations } from "@lazuli/db/registrations";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { badRequest, conflict } from "../../trpc/errors.js";
import { settleCancellation, settleRefund } from "./payment-cancellation.js";
import { loadSettlementItems } from "./settlement-data.js";
import { listedBalanceCents } from "./settlement-history.js";
import { takeBackReceipts } from "./student-ledger-cancel.js";
import {
  isAgreedAgain,
  isRecharged,
  replayReceipts,
  writeUncounted,
} from "./student-ledger-recharge.js";
import { sellBooks } from "./student-ledger-books.js";
import { restoreCharges, writeCharges } from "./student-ledger-charges.js";
import { chosenReceipt } from "./student-ledger-choice.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import { factsChange, factsDifference, plainFacts, type Facts } from "./student-ledger-facts.js";
import {
  changedReceipts,
  fundingOf,
  keptReceipts,
  nothingToPost,
  postingOf,
  wantedFunding,
  withExtension,
  type Target,
} from "./student-ledger-funding.js";
import { enterReceipts } from "./student-ledger-receipts.js";
import { writeRefunds } from "./student-ledger-refunds.js";
import { assertOneFee, recordEnrollment, writePeriods } from "./student-ledger-registration.js";
import { writeRisks } from "./student-ledger-risk.js";
import { readStudentLedger } from "./student-ledger.js";

/** What one student's ledger has to say in the end. */
export type LedgerGoal = { studentId: string; wanted: Facts };
type Known = Facts & Pick<StudentLedger, "timelines">;
export type Student = LedgerGoal & { now: Known };

export async function readFacts(context: LedgerContext, studentId: string): Promise<Known> {
  const { enrollments, charges, timelines } = await readStudentLedger(context.database, {
    studentId,
    now: context.now,
  });
  return { enrollments, charges, timelines };
}

const none: Target[] = [];
const byId = <T extends { id: string }>(rows: T[]): Map<string, T> =>
  new Map(rows.map((row) => [row.id, row]));

/** Compared without telling late fee from interest, but written as they were previewed. */
const written = (plain: LedgerCharge[], rows: LedgerCharge[]): Map<string, LedgerCharge> => {
  const settled = new Map(rows.map((row) => [row.id, row.settled]));
  return byId(plain.map((row) => ({ ...row, settled: row.settled && settled.get(row.id)! })));
};

/** Charges that change by themselves or whose money goes somewhere else than it did. */
export function plansOf({ studentId, now, wanted }: Student): ChargePlan[] {
  const plain = { now: plainFacts(now), wanted: plainFacts(wanted) };
  const changed = new Set(factsChange(plain.now, plain.wanted).charges.map(({ id }) => id));
  const sent = fundingOf(plain.now);
  const targets = wantedFunding(plain.wanted);
  const sides = {
    now: written(plain.now.charges, now.charges),
    wanted: written(plain.wanted.charges, wanted.charges),
  };
  const enrollments = byId(wanted.enrollments);
  return [...new Set([...sides.now.keys(), ...sides.wanted.keys()])]
    .map((id) => {
      const target = sides.wanted.get(id) ?? null;
      return {
        id,
        studentId,
        now: sides.now.get(id) ?? null,
        wanted: target,
        timeline: now.timelines[id],
        enrollment: enrollments.get(target?.enrollmentId ?? ""),
        sent: sent.get(id) ?? none,
        targets: targets.get(id) ?? none,
      };
    })
    .filter((plan) => changed.has(plan.id) || !sameTargets(plan));
}

const targetText = (rows: Target[]): string =>
  rows
    .map(({ kind, id, cents }) => `${kind}:${id}:${cents}`)
    .toSorted((left, right) => left.localeCompare(right))
    .join("|");
const sameTargets = ({ sent, targets }: ChargePlan): boolean =>
  targetText(sent) === targetText(targets);

/** The receipts stay, and what they were charged is worked out again once the charge is written. */
const chargedAgain = (context: LedgerContext, plan: ChargePlan): boolean =>
  isRecharged(plan) || isAgreedAgain(context, plan);

/** Whether the receipts still on the charge already are, or can grow into, what is wanted. */
function fits(plan: ChargePlan, context: LedgerContext): boolean {
  const { now, wanted, sent, targets } = plan;
  if (!now || now.receipts.length === 0 || chargedAgain(context, plan)) return true;
  if (!wanted) return false;
  if (keptReceipts(now.receipts, wanted.receipts) < now.receipts.length) return false;
  if (chosenReceipt(plan, context.now)) return true;
  if (keptReceipts(now.receipts, wanted.receipts, "BY_DATE") < now.receipts.length) return false;
  const posting = postingOf({ now: withExtension(now, wanted), wanted }, { sent, wanted: targets });
  if (!posting) return false;
  // Without a new receipt there is nothing to carry a difference.
  return wanted.receipts.length > now.receipts.length || nothingToPost(posting);
}

type Reach = "CHANGED" | "SINCE_CHANGED" | "ALL";
const REACHES: Reach[] = ["CHANGED", "SINCE_CHANGED", "ALL"];

/** The receipts that have to leave for the charge to be able to end as it was previewed. */
function leaving(
  plan: ChargePlan,
  { reach, context }: { reach: Reach; context: LedgerContext },
): string[] {
  const { now, wanted } = plan;
  if (!now || fits(plan, context)) return [];
  if (reach === "CHANGED") return changedReceipts(now.receipts, wanted?.receipts ?? []);
  const kept =
    reach === "ALL" || !wanted ? 0 : keptReceipts(now.receipts, wanted.receipts, "BY_DATE");
  const from = Math.min(kept, now.receipts.length - 1);
  return now.receipts.slice(from).map(({ id }) => id);
}

/** Works out again what the receipts that stay were charged; says why when they do not fit. */
export async function settleRest(
  { database, actor }: LedgerContext,
  left: { installmentIds: string[]; paymentAllocationIds: string[] },
): Promise<TRPCError | null> {
  try {
    await settleCancellation(database, { ...left, staffUserId: actor.id });
    return null;
  } catch (error) {
    // Another receipt may still come in and make them fit, so it only matters in the end.
    if (error instanceof TRPCError && error.code === "BAD_REQUEST") return error;
    throw error;
  }
}

/** Only what changed leaves; when the rest does not fit it, what came later leaves too, or all. */
async function takeBackMoney(
  context: LedgerContext,
  students: Student[],
): Promise<TRPCError | null> {
  let misfit: TRPCError | null = null;
  for (const reach of REACHES) {
    const plans = students.flatMap((student) => plansOf(student));
    const rows = plans
      .map((plan) => ({ id: plan.id, receiptIds: leaving(plan, { reach, context }) }))
      .filter(({ receiptIds }) => receiptIds.length > 0);
    if (rows.length === 0) continue;
    const paymentAllocationIds = await takeBackReceipts(
      context,
      rows.flatMap(({ id, receiptIds }) =>
        receiptIds.map((receiptId) => ({ chargeId: id, receiptId })),
      ),
    );
    misfit = await settleRest(context, {
      installmentIds: rows.map(({ id }) => id),
      paymentAllocationIds,
    });
    for (const student of students) student.now = await readFacts(context, student.studentId);
  }
  return misfit;
}

async function restoreRemoved(context: LedgerContext, student: Student): Promise<void> {
  const known = byId(student.now.charges);
  const missing = student.wanted.charges.filter(({ id }) => !known.has(id));
  const ids = missing.map(({ id }) => id);
  if (await restoreCharges(context, ids)) student.now = await readFacts(context, student.studentId);
}

/** No receipt may be worth more on the books than what its charge asks for. */
async function assertBooks(context: LedgerContext, ids: string[]): Promise<void> {
  const items = await loadSettlementItems(context.database, ids);
  const over = items.find((item) => !item.waivedAt && listedBalanceCents(item) < 0);
  if (over)
    throw badRequest(
      "O valor recebido passa do que uma das cobranças vale. Confira os valores e salve de novo.",
    );
}

async function payerOf({ database, studentId, now }: LedgerContext): Promise<string | undefined> {
  const { details } = await readStudentLedger(database, { studentId, now });
  return details.payer?.id;
}

/** The charge and the ones its money goes to. */
const reachedBy = ({ wanted, targets }: ChargePlan): string[] => [
  ...(wanted ? [wanted.id] : []),
  ...targets.filter(({ kind }) => kind === "charge").map(({ id }) => id),
];

/** An enrollment that takes a credit has to be on record before the money points to it. */
async function recordCredited(context: LedgerContext, { wanted }: Student): Promise<void> {
  for (const enrollment of wanted.enrollments)
    if (enrollment.credits.length > 0) await recordEnrollment(context, enrollment);
}

/**
 * Takes the ledgers to what was previewed and reads them again. Whatever the books say that the
 * preview did not refuses everything, so no amount is ever saved that nobody saw.
 */
export async function reachLedger(
  context: LedgerContext,
  goals: LedgerGoal[],
): Promise<Map<string, Facts>> {
  const students: Student[] = [];
  for (const goal of goals)
    students.push({ ...goal, now: await readFacts(context, goal.studentId) });
  for (const student of students) await restoreRemoved(context, student);
  const readAgain = async (isChanged: boolean): Promise<void> => {
    if (!isChanged) return;
    for (const student of students) student.now = await readFacts(context, student.studentId);
  };
  await readAgain(await writeUncounted(context, { sides: students, way: "BACK" }));
  const unsettled = await writeRefunds(context, students);
  await readAgain(unsettled !== null);
  await readAgain(await writeUncounted(context, { sides: students, way: "OUT" }));
  const misfit = await takeBackMoney(context, students);
  const payerId = context.payerId ?? (await payerOf(context));
  const touched: string[] = [];
  for (const student of students) {
    const plans = plansOf(student);
    await recordCredited(context, student);
    if (student.studentId === context.studentId)
      await sellBooks(context, { now: student.now, wanted: student.wanted, payerId });
    await writeCharges(context, {
      plans,
      before: byId(student.now.enrollments),
      payerId,
    });
    await assertOneFee(context, plans);
    await writePeriods(context, { before: student.now, wanted: student.wanted });
    touched.push(...plans.flatMap((plan) => reachedBy(plan)));
    student.now = {
      ...student.now,
      charges: carried(student),
    };
    await chargeAgain(context, { student, plans, unsettled: unsettled ?? [] });
  }
  await enterReceipts(
    context,
    students.flatMap((student) => plansOf(student)),
  );
  await assertBooks(context, [...new Set(touched)]);
  await settleRegistrations(
    context.database,
    students.map(({ studentId }) => studentId),
  );
  for (const { studentId, now, wanted } of students)
    if (studentId === context.studentId)
      await writeRisks(context, { before: now.enrollments, wanted: wanted.enrollments });
  return confirm(context, { students, misfit });
}

/**
 * Works out again what the receipts of a charge were charged, now that its date, amount or terms
 * are others. One that still ends differently from the preview is entered again as it was seen.
 */
async function chargeAgain(
  context: LedgerContext,
  { student, plans, unsettled }: { student: Student; plans: ChargePlan[]; unsettled: string[] },
): Promise<void> {
  const again = plans.filter((plan) => isRecharged(plan));
  const recharged = again.map(({ id }) => id);
  const agreed = plans.filter((plan) => isAgreedAgain(context, plan)).map(({ id }) => id);
  const ids = [...recharged, ...agreed, ...unsettled];
  if (ids.length === 0) return;
  for (const isRedated of [true, false]) {
    const rows = again.filter(({ now, wanted }) => (now?.due !== wanted?.due) === isRedated);
    if (rows.length > 0)
      await replayReceipts(context, { ids: rows.map(({ id }) => id), isRedated });
  }
  if (unsettled.length > 0)
    await settleRefund(context.database, {
      installmentIds: unsettled,
      staffUserId: context.actor.id,
    });
  const takeOver = async (): Promise<void> => {
    const { charges } = await readFacts(context, student.studentId);
    const found = byId(charges.filter(({ id }) => ids.includes(id)));
    student.now.charges = student.now.charges.map((row) => found.get(row.id) ?? row);
  };
  await takeOver();
  const off = plansOf(student).filter(({ id }) => ids.includes(id));
  const receipts = off.flatMap(({ id, now }) =>
    (now?.receipts ?? []).map((receipt) => ({ chargeId: id, receiptId: receipt.id })),
  );
  if (receipts.length === 0) return;
  const paymentAllocationIds = await takeBackReceipts(context, receipts);
  await settleRest(context, { installmentIds: off.map(({ id }) => id), paymentAllocationIds });
  await takeOver();
}

async function confirm(
  context: LedgerContext,
  { students, misfit }: { students: Student[]; misfit: TRPCError | null },
): Promise<Map<string, Facts>> {
  const reached = new Map<string, Facts>();
  for (const { studentId, wanted } of students) {
    const found = await readFacts(context, studentId);
    const difference = factsDifference(wanted, found);
    if (difference && misfit) throw misfit;
    if (difference)
      throw conflict(`Nada foi salvo: a conta do sistema ficou diferente da prévia. ${difference}`);
    reached.set(studentId, found);
  }
  return reached;
}

/** The charges as they are once written, with only the receipts that did not leave. */
function carried({ now, wanted }: Student): LedgerCharge[] {
  const before = byId(now.charges);
  return wanted.charges.map((charge) => {
    const known = before.get(charge.id);
    return {
      ...charge,
      receipts: known?.receipts ?? [],
      settled: known ? withExtension(known, charge).settled : null,
      credits: known?.credits ?? [],
    };
  });
}
