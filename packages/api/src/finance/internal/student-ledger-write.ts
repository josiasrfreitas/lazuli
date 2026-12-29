import { TRPCError } from "@trpc/server";
import { sameFacts } from "@lazuli/domain/student-ledger";
import { settleRegistrations } from "@lazuli/db/registrations";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { badRequest, conflict } from "../../trpc/errors.js";
import { settleCancellation, settleRefund } from "./payment-cancellation.js";
import { loadSettlementItems } from "./settlement-data.js";
import { listedBalanceCents } from "./settlement-history.js";
import { receiptKey, takeBackReceipts } from "./student-ledger-cancel.js";
import {
  isAgreedAgain,
  isRecharged,
  replayReceipts,
  returnEntries,
  writeUncounted,
} from "./student-ledger-recharge.js";
import { sellBooks } from "./student-ledger-books.js";
import { restoreCharges, writeCharges } from "./student-ledger-charges.js";
import { chosenReceipt } from "./student-ledger-choice.js";
import {
  beginClosing,
  finishClosing,
  reopenEnrollments,
  withPlacedClasses,
} from "./student-ledger-closing.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import {
  factsChange,
  factsDifference,
  movesSplit,
  plainFacts,
  type Facts,
} from "./student-ledger-facts.js";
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
import { returnImported } from "./student-ledger-imported.js";
import { enterReceipts } from "./student-ledger-receipts.js";
import { writeRefunds } from "./student-ledger-refunds.js";
import { assertOneFee, recordEnrollment, writePeriods } from "./student-ledger-registration.js";
import { writeRisks } from "./student-ledger-risk.js";
import { dropAgreements, writeSheet } from "./student-ledger-sheet.js";
import { enterClasses } from "./student-ledger-sheet-classes.js";
import { readStudentLedger } from "./student-ledger.js";

/** What one student's ledger has to say in the end. */
export type LedgerGoal = { studentId: string; wanted: Facts };
type Known = Facts & Pick<StudentLedger, "timelines" | "unlinkedClasses" | "details">;
export type Student = LedgerGoal & { now: Known };

export async function readFacts(context: LedgerContext, studentId: string): Promise<Known> {
  return readStudentLedger(context.database, { studentId, now: context.now });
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
    .filter(
      (plan) => changed.has(plan.id) || movesSplit(plan.now, plan.wanted) || !sameTargets(plan),
    );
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

/** Whether what comes in now, or nothing at all, takes the charge from here to what is wanted. */
function reachesByPosting(
  { now, wanted }: { now: LedgerCharge; wanted: LedgerCharge },
  { sent, targets }: Pick<ChargePlan, "sent" | "targets">,
): boolean {
  const posting = postingOf({ now: withExtension(now, wanted), wanted }, { sent, wanted: targets });
  if (!posting) return false;
  // Without a new receipt there is nothing to carry a difference.
  return wanted.receipts.length > now.receipts.length || nothingToPost(posting);
}

/** Whether the receipts still on the charge already are, or can grow into, what is wanted. */
function fits(plan: ChargePlan, context: LedgerContext): boolean {
  const { now, wanted } = plan;
  if (!now) return true;
  // Money that all went back is history: it leaves with the charge and returns with it, untouched.
  if (!wanted) return now.receipts.every(({ cents }) => cents === 0);
  if (now.receipts.length === 0 || chargedAgain(context, plan)) return true;
  // The receipt has to be entered again for its late fee to be another.
  if (movesSplit(now, wanted)) return false;
  if (keptReceipts(now.receipts, wanted.receipts) < now.receipts.length) return false;
  if (chosenReceipt(plan, context.now)) return true;
  if (keptReceipts(now.receipts, wanted.receipts, "BY_DATE") < now.receipts.length) return false;
  return reachesByPosting({ now, wanted }, plan);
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

/**
 * A receipt taken back still shows for what was given back of it. To be entered again it counts as
 * gone, since nothing of it stands on the charge.
 */
function withoutEmptied(charges: LedgerCharge[], taken: ReadonlySet<string>): LedgerCharge[] {
  return charges.map((row) => ({
    ...row,
    receipts: row.receipts.filter(
      ({ id, cents }) => cents > 0 || !taken.has(receiptKey({ chargeId: row.id, receiptId: id })),
    ),
  }));
}

/** Only what changed leaves; when the rest does not fit it, what came later leaves too, or all. */
async function takeBackMoney(
  context: LedgerContext,
  { students, unsettled }: { students: Student[]; unsettled: string[] },
): Promise<TRPCError | null> {
  // Money that came back is only told apart once its charge is written.
  const waits = ({ id, now, wanted }: ChargePlan): boolean =>
    unsettled.includes(id) && sameFacts(now?.receipts, wanted?.receipts);
  let misfit: TRPCError | null = null;
  const taken = new Set<string>();
  for (const reach of REACHES) {
    const plans = students.flatMap((student) => plansOf(student)).filter((plan) => !waits(plan));
    const rows = plans
      .map((plan) => ({ id: plan.id, receiptIds: leaving(plan, { reach, context }) }))
      .filter(({ receiptIds }) => receiptIds.length > 0);
    if (rows.length === 0) continue;
    const receipts = rows.flatMap(({ id, receiptIds }) =>
      receiptIds.map((receiptId) => ({ chargeId: id, receiptId })),
    );
    const paymentAllocationIds = await takeBackReceipts(context, receipts);
    for (const receipt of receipts) taken.add(receiptKey(receipt));
    misfit = await settleRest(context, {
      installmentIds: rows.map(({ id }) => id),
      paymentAllocationIds,
    });
    for (const student of students) {
      const now = await afterRefunds(context, student);
      student.now = { ...now, charges: withoutEmptied(now.charges, taken) };
    }
  }
  return misfit;
}

/**
 * A canceled charge whose money came back reads as paid, but it still has to be opened again, with
 * its book, before that money is settled or a receipt after it leaves.
 */
async function afterRefunds(context: LedgerContext, { studentId, now }: Student): Promise<Known> {
  const canceled = new Set(now.charges.filter((row) => row.canceled).map(({ id }) => id));
  const read = await readFacts(context, studentId);
  const charges = read.charges.map((row) =>
    canceled.has(row.id) ? { ...row, canceled: true } : row,
  );
  return { ...read, charges };
}

const isEmptied = (charge: LedgerCharge | undefined): boolean =>
  charge !== undefined &&
  charge.receipts.length > 0 &&
  charge.receipts.every(({ cents }) => cents === 0);

async function restoreRemoved(context: LedgerContext, student: Student): Promise<void> {
  const known = byId(student.now.charges);
  const missing = student.wanted.charges.filter(({ id }) => !known.has(id));
  const ids = missing.map(({ id }) => id);
  const removed = await context.database.installment.findMany({
    where: { id: { in: ids }, deletedAt: {} },
    select: { id: true, deletedAt: true },
  });
  if (!(await restoreCharges(context, ids))) return;
  student.now = await readFacts(context, student.studentId);
  // Removed with receipts given back, it lost for a time what they had on the books.
  const back = byId(student.now.charges);
  const emptied = new Set(
    missing
      .filter(
        ({ id, settled }) =>
          // Going further back, to before the money was returned, it needs them all the same.
          isEmptied(back.get(id)) && !sameFacts(back.get(id)?.settled, settled),
      )
      .map(({ id }) => id),
  );
  if (!context.reverting || emptied.size === 0) return;
  await returnEntries(
    context,
    removed.filter(({ id }) => emptied.has(id)),
  );
  student.now = await readFacts(context, student.studentId);
}

const isOwn = ({ studentId }: Student, context: LedgerContext): boolean =>
  studentId === context.studentId;

/** What a new enrollment or an ending changes, or brings back, around the charges has to be there before them. */
async function prepareEnding(context: LedgerContext, students: Student[]): Promise<void> {
  const student = students.find((row) => isOwn(row, context));
  if (!student) return;
  const reopened = await reopenEnrollments(context, student.wanted);
  if (await writeSheet(context, student)) student.now = await readFacts(context, student.studentId);
  const begun = await beginClosing(context, student);
  if (reopened || begun) student.now = await readFacts(context, student.studentId);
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

/** The charges of one student as they are wanted, with their periods; returns what money reaches. */
async function writeStudent(
  context: LedgerContext,
  input: { student: Student; payerId: string | undefined; unsettled: string[] },
): Promise<string[]> {
  const { student, payerId, unsettled } = input;
  const plans = plansOf(student);
  await recordCredited(context, student);
  if (isOwn(student, context))
    await sellBooks(context, { now: student.now, wanted: student.wanted, payerId });
  await writeCharges(context, { plans, before: byId(student.now.enrollments), payerId });
  await assertOneFee(context, plans);
  await writePeriods(context, { before: student.now, wanted: student.wanted });
  student.now = { ...student.now, charges: carried(student) };
  await chargeAgain(context, { student, plans, unsettled });
  return plans.flatMap((plan) => reachedBy(plan));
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
  await prepareEnding(context, students);
  for (const student of students) await restoreRemoved(context, student);
  const readAgain = async (isChanged: boolean): Promise<void> => {
    if (!isChanged) return;
    for (const student of students) student.now = await afterRefunds(context, student);
  };
  await readAgain(await writeUncounted(context, { sides: students, way: "BACK" }));
  const unsettled = await writeRefunds(context, students);
  await readAgain(unsettled !== null);
  await readAgain(await writeUncounted(context, { sides: students, way: "OUT" }));
  const misfit = await takeBackMoney(context, { students, unsettled: unsettled ?? [] });
  const payerId = context.payerId ?? (await payerOf(context));
  const received = students
    .flatMap((student) => plansOf(student))
    .filter(({ now, wanted }) => now?.receipts.length === 0 && Boolean(wanted?.receipts.length));
  const touched: string[] = [];
  for (const student of students)
    touched.push(
      ...(await writeStudent(context, { student, payerId, unsettled: unsettled ?? [] })),
    );
  await enterReceipts(
    context,
    students.flatMap((student) => plansOf(student)),
  );
  await returnImported(
    context,
    received.map(({ id, wanted }) => ({ id, receipts: wanted?.receipts ?? [] })),
  );
  await assertBooks(context, [...new Set(touched)]);
  await settleEnrollments(context, students);
  return confirm(context, { students, misfit });
}

/** What the charges leave ready: the ending, the classes, the links of the enrollments and their risk. */
async function settleEnrollments(context: LedgerContext, students: Student[]): Promise<void> {
  await finishClosing(context, () => readFacts(context, context.studentId));
  const own = students.find((row) => isOwn(row, context));
  if (own) await enterClasses(context, own.wanted);
  await dropAgreements(context);
  await settleRegistrations(
    context.database,
    students.map(({ studentId }) => studentId),
  );
  for (const student of students)
    if (isOwn(student, context))
      await writeRisks(context, {
        before: student.now.enrollments,
        wanted: student.wanted.enrollments,
      });
}

/** The ones whose date changed first, and then the rest. */
async function replayRecharged(context: LedgerContext, again: ChargePlan[]): Promise<void> {
  for (const isRedated of [true, false]) {
    const rows = again.filter(({ now, wanted }) => (now?.due !== wanted?.due) === isRedated);
    if (rows.length > 0)
      await replayReceipts(context, { ids: rows.map(({ id }) => id), isRedated });
  }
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
  await replayRecharged(context, again);
  if (unsettled.length > 0)
    await settleRefund(context.database, {
      installmentIds: unsettled,
      staffUserId: context.actor.id,
    });
  const takeOver = async (taken = new Set<string>()): Promise<void> => {
    const now = await readFacts(context, student.studentId);
    const charges = withoutEmptied(now.charges, taken);
    const found = byId(charges.filter(({ id }) => ids.includes(id)));
    student.now.charges = student.now.charges.map((row) => found.get(row.id) ?? row);
  };
  await takeOver();
  const misread = plansOf(student).filter((plan) => unsettled.includes(plan.id));
  if (misread.length > 0) {
    // The refund had changed what later receipts were charged, so all of them are read again.
    await replayReceipts(context, { ids: misread.map(({ id }) => id), isRedated: false });
    await takeOver();
  }
  const off = plansOf(student).filter(({ id }) => ids.includes(id));
  const receipts = off.flatMap(({ id, now, wanted }) =>
    // A late fee typed by hand came with the last receipt; the ones before it are already right.
    (now?.receipts ?? [])
      .slice(movesSplit(now, wanted) ? -1 : 0)
      .map((receipt) => ({ chargeId: id, receiptId: receipt.id })),
  );
  if (receipts.length === 0) return;
  const paymentAllocationIds = await takeBackReceipts(context, receipts);
  await settleRest(context, { installmentIds: off.map(({ id }) => id), paymentAllocationIds });
  await takeOver(new Set(receipts.map((receipt) => receiptKey(receipt))));
}

async function confirm(
  context: LedgerContext,
  { students, misfit }: { students: Student[]; misfit: TRPCError | null },
): Promise<Map<string, Facts>> {
  const reached = new Map<string, Facts>();
  for (const student of students) {
    const { studentId } = student;
    const found = await readFacts(context, studentId);
    const wanted = isOwn(student, context)
      ? withPlacedClasses(context, { wanted: student.wanted, found })
      : student.wanted;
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
