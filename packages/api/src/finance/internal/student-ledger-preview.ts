import type { ReceiptChoice } from "@lazuli/domain";
import type { TRPCError } from "@trpc/server";
import { sameFacts, withoutImported } from "@lazuli/domain/student-ledger";
import type { LedgerCharge, SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { listedBalanceCents, standingCents } from "./settlement-history.js";
import { settleRefund } from "./payment-cancellation.js";
import { takeBackReceipts } from "./student-ledger-cancel.js";
import { ledgerContext, type ChargePlan, type LedgerContext } from "./student-ledger-context.js";
import { chargeTitle } from "./student-ledger-facts.js";
import { changedReceipts, missingTargets } from "./student-ledger-funding.js";
import { replayReceipts } from "./student-ledger-recharge.js";
import { enterReceipts } from "./student-ledger-receipts.js";
import { writeRefunds } from "./student-ledger-refunds.js";
import { holdLedger, replaced, type Request } from "./student-ledger-save.js";
import { plansOf, readFacts, settleRest, type Student } from "./student-ledger-write.js";
import { readStudentLedger } from "./student-ledger.js";

/** What staff had decided about a receipt, which its correction keeps. */
type Decision = { choice: ReceiptChoice; writtenOff: boolean };

function decisionsOf(item: SettlementItem): [string, Decision][] {
  return item.allocations
    .filter((row) => row.creditFromId === null && standingCents(row) > 0)
    .map((row) => {
      const typed = (role: SettlementItem["adjustments"][number]["role"]): number =>
        item.adjustments
          .filter((entry) => entry.paymentAllocationId === row.id && entry.role === role)
          .reduce((sum, { amountCents }) => sum + amountCents, 0);
      const { grantsPunctuality, forgivesCharges, replacesInterest } = row;
      const choice = {
        lateFeeCents: typed("RECEIPT_LATE_FEE"),
        ...(replacesInterest && { interestCents: typed("RECEIPT_TYPED_INTEREST") }),
        grantsPunctuality,
        forgivesCharges,
      };
      return [row.receiptId ?? row.id, { choice, writtenOff: typed("RECEIPT_WRITE_OFF") < 0 }];
    });
}

/** Everything of a charge but its money. */
const withoutMoney = (charge: LedgerCharge): LedgerCharge => ({
  ...charge,
  receipts: [],
  settled: null,
  credits: [],
});

/** The preview is only for receipts; the page works out everything else by itself. */
function assertOnlyReceipts({ now, wanted }: ChargePlan): void {
  if (!now || !wanted || !sameFacts(withoutMoney(now), withoutMoney(wanted)))
    throw badRequest("Só a correção ou a retirada de um recebimento tem esta prévia.");
}

type Entered = NonNullable<ChargePlan["posted"]>[number];
function enteredAgain(plan: ChargePlan, decisions: Map<string, Decision>): Entered[] {
  const { now, wanted, sent, targets } = plan;
  if (!now || !wanted) return [];
  const known = new Set(now.receipts.map(({ id }) => id));
  const fresh = wanted.receipts
    .filter(({ id }) => !known.has(id))
    .toSorted((left, right) => left.on.localeCompare(right.on));
  const missing = missingTargets(targets, sent);
  if (!missing)
    throw badRequest(`${chargeTitle(wanted)}: o que já foi recebido não cabe na divisão enviada.`);
  return fresh.map((receipt, index) => {
    const elsewhere = index === fresh.length - 1 ? missing : [];
    const own = receipt.cents - elsewhere.reduce((sum, { cents }) => sum + cents, 0);
    const { choice, writtenOff } = decisions.get(receipt.id) ?? { choice: {}, writtenOff: false };
    return { receipt, own, choice, writtenOff, targets: elsewhere };
  });
}

/** Enters each corrected receipt as the server would, so whatever it costs is what comes out. */
async function enterAgain(
  context: LedgerContext,
  { student, decisions }: { student: Student; decisions: Map<string, Decision> },
): Promise<void> {
  const rows = plansOf(student).map((plan) => ({ plan, posted: enteredAgain(plan, decisions) }));
  const rounds = Math.max(0, ...rows.map(({ posted }) => posted.length));
  for (let round = 0; round < rounds; round += 1)
    await enterReceipts(
      context,
      rows.flatMap(({ plan, posted }) => {
        const next = posted.slice(round, round + 1);
        return next.length > 0 ? [{ ...plan, posted: next }] : [];
      }),
    );
}

/** Writes the refunds, and reads the student again when one was taken off the books. */
async function refundsBack(context: LedgerContext, student: Student): Promise<string[] | null> {
  const cameBack = await writeRefunds(context, [student]);
  if (!cameBack) return null;
  if (cameBack.length > 0) {
    // As if the money had never gone back: every receipt is charged again, as the save does.
    await settleRefund(context.database, {
      installmentIds: cameBack,
      staffUserId: context.actor.id,
    });
    await replayReceipts(context, { ids: cameBack, isRedated: false });
  }
  student.now = await readFacts(context, student.studentId);
  return cameBack;
}

/** No receipt may be worth more than its charge; `misfit` already says why, when there was one. */
async function assertFits(
  { database }: LedgerContext,
  { ids, misfit }: { ids: string[]; misfit: TRPCError | null },
): Promise<void> {
  const after = await loadSettlementItems(database, ids);
  if (after.some((item) => !item.waivedAt && listedBalanceCents(item) < 0))
    throw (
      misfit ??
      badRequest("O valor recebido passa do que a cobrança vale. Confira os valores de novo.")
    );
}

function receiptPlans(student: Student): ChargePlan[] {
  const plans = plansOf(student);
  for (const plan of plans) assertOnlyReceipts(plan);
  return plans;
}

/**
 * What correcting, removing or refunding a receipt leaves behind when something came after it. It
 * writes what the save would, so it only runs in a transaction that is thrown away.
 */
export async function previewStudentLedger(
  request: Request<SaveStudentLedgerInput>,
): Promise<StudentLedger> {
  const { database, values, actor, now } = request;
  const { studentId } = values;
  if (values.others?.length)
    throw badRequest("A prévia é só das cobranças deste aluno. Atualize a página.");
  const ledger = await holdLedger(request);
  const context = ledgerContext(database, { ...values, actor, now });
  const student: Student = {
    studentId,
    now: ledger,
    wanted: {
      enrollments: ledger.enrollments,
      charges: replaced(ledger.charges, values.charges),
    },
  };
  const plans = receiptPlans(student);
  student.wanted = withoutImported(student.wanted, ledger);
  const ids = plans.map(({ id }) => id);
  const before = await loadSettlementItems(database, ids);
  const decisions = new Map(before.flatMap((item) => decisionsOf(item)));
  const cameBack = await refundsBack(context, student);
  // Everything that this money had paid is as the books say now, also in the charges it went to.
  if (values.undoneRefunds?.length) student.wanted = student.now;
  const paymentAllocationIds = await takeBackReceipts(
    context,
    plansOf(student).flatMap((plan) =>
      changedReceipts(plan.now?.receipts ?? [], plan.wanted?.receipts ?? []).map((receiptId) => ({
        chargeId: plan.id,
        receiptId,
      })),
    ),
  );
  const misfit = await settleRest(context, { installmentIds: ids, paymentAllocationIds });
  student.now = await readFacts(context, studentId);
  await enterAgain(context, { student, decisions });
  await assertFits(context, { ids: [...new Set([...ids, ...(cameBack ?? [])])], misfit });
  const reached = await readStudentLedger(database, { studentId, now });
  return { ...reached, version: ledger.version, changes: ledger.changes };
}
