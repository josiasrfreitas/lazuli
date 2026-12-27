import { createHash } from "node:crypto";
import type { Prisma } from "@lazuli/db";
import { flipChange, rewindTo, sameFacts } from "@lazuli/domain/student-ledger";
import {
  z,
  ledgerChargeSchema,
  type LedgerChange,
  type LedgerCharge,
  type RevertStudentLedgerInput,
  type SaveStudentLedgerInput,
  type StudentLedger,
} from "@lazuli/validators";
import { lockStudentContracts } from "../../students/lock.js";
import { badRequest, conflict } from "../../trpc/errors.js";
import { linkEntries, lockInstallments } from "./payment-store.js";
import { readSoldBooks, sellAgain, takeBackBooks } from "./student-ledger-books.js";
import { ledgerContext, type LedgerActor, type LedgerContext } from "./student-ledger-context.js";
import { chargeTitle, factsChange, type Facts } from "./student-ledger-facts.js";
import { assertStillOwed } from "./student-ledger-owed.js";
import { reachLedger, type LedgerGoal } from "./student-ledger-write.js";
import { resolvePayer } from "./orders.js";
import { chargeVersion } from "./student-ledger-others.js";
import { readStudentLedger } from "./student-ledger.js";
import { sortStrings, type FinanceDatabase } from "./shared.js";

type Request<Values> = {
  database: FinanceDatabase;
  values: Values;
  actor: LedgerActor;
  now: Date;
};
const otherChangesSchema = z.array(
  z
    .object({
      studentId: z.string().uuid(),
      id: z.string().uuid(),
      before: ledgerChargeSchema,
      after: ledgerChargeSchema,
    })
    .strict(),
);
type OtherChange = z.infer<typeof otherChangesSchema>[number];

const STALE = "O financeiro deste aluno mudou em outra tela. Confira como ficou e salve de novo.";
const json = (value: object): Prisma.InputJsonValue => structuredClone(value);
const read = (
  { database, now }: Pick<Request<never>, "database" | "now">,
  studentId: string,
): Promise<StudentLedger> => readStudentLedger(database, { studentId, now });

/**
 * One request at a time, and the same request only once: a repeated one finds the ledger as the
 * first left it. Then holds everything of the student that money depends on.
 */
async function begin(
  request: Request<{ commandId: string; studentId: string; version: string }>,
): Promise<{ ledger: StudentLedger; repeated: boolean }> {
  const { database, values, actor, now } = request;
  const { commandId, studentId, version } = values;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${commandId}, 0))`;
  const fingerprint = createHash("sha256").update(JSON.stringify(values)).digest("hex");
  const done = await database.studentLedgerCommand.findUnique({ where: { id: commandId } });
  if (done) {
    if (done.fingerprint !== fingerprint)
      throw conflict(
        "Este pedido já foi usado com outros dados. Confira o financeiro e salve de novo.",
      );
    return { ledger: await read(request, studentId), repeated: true };
  }
  await lockStudentContracts(database, studentId);
  const { charges } = await read(request, studentId);
  const chargeIds = sortStrings(charges.map(({ id }) => id));
  await lockInstallments(database, chargeIds);
  const seen = await read(request, studentId);
  if (seen.version !== version) throw conflict(STALE);
  await linkEntries(database, chargeIds);
  await database.studentLedgerCommand.create({
    data: { id: commandId, createdAt: now, studentId, fingerprint, actorId: actor.id },
  });
  return { ledger: await read(request, studentId), repeated: false };
}

function replaced<T extends { id: string }>(
  rows: T[],
  change: { put: T[]; remove: string[] },
): T[] {
  const gone = new Set([...change.remove, ...change.put.map(({ id }) => id)]);
  const kept = rows.filter(({ id }) => !gone.has(id));
  if (gone.size < change.remove.length + change.put.length)
    throw badRequest("A mesma cobrança aparece duas vezes. Atualize a página e tente de novo.");
  return [...kept, ...change.put];
}

type Other = NonNullable<SaveStudentLedgerInput["others"]>[number];

async function ownersOf(database: FinanceDatabase, ids: string[]): Promise<Map<string, string>> {
  const rows = await database.installment.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      order: {
        select: {
          contract: { select: { studentId: true } },
          beneficiaries: { where: { deletedAt: null }, select: { studentId: true } },
        },
      },
    },
  });
  return new Map(
    rows.flatMap(({ id, order }) => {
      const owner = order.contract?.studentId ?? order.beneficiaries[0]?.studentId;
      return owner ? [[id, owner] as const] : [];
    }),
  );
}

/** The charge with the new receipt, refused when it is not the one that was seen. */
function receivedFor(facts: Facts, other: Other): { before: LedgerCharge; after: LedgerCharge } {
  const before = facts.charges.find(({ id }) => id === other.chargeId);
  const enrollment = facts.enrollments.find(({ id }) => id === before?.enrollmentId);
  if (!before || chargeVersion(before, enrollment ?? null) !== other.version)
    throw conflict(
      `${before ? chargeTitle(before) : "A cobrança"} de outro aluno mudou depois que você abriu. Nada foi salvo; confira e salve de novo.`,
    );
  const receipts = [...before.receipts, other.receipt];
  return { before, after: { ...before, receipts, settled: other.settled } };
}

/** The students the charges belong to, with the charges held until the end. */
async function heldOwners(
  database: FinanceDatabase,
  chargeIds: string[],
): Promise<Map<string, string>> {
  const ids = sortStrings(chargeIds);
  await lockInstallments(database, ids);
  await linkEntries(database, ids);
  return ownersOf(database, ids);
}

/** Other students' charges, held until the end and refused when they are not the ones seen. */
async function otherGoals(
  request: Request<SaveStudentLedgerInput>,
): Promise<{ goals: LedgerGoal[]; changes: OtherChange[] }> {
  const { database, values } = request;
  const others = values.others ?? [];
  if (others.length === 0) return { goals: [], changes: [] };
  const owners = await heldOwners(
    database,
    others.map(({ chargeId }) => chargeId),
  );
  const ledgers = new Map<string, StudentLedger>();
  const goals = new Map<string, LedgerGoal>();
  const changes: OtherChange[] = [];
  for (const other of others) {
    const studentId = owners.get(other.chargeId);
    if (!studentId || studentId === values.studentId)
      throw badRequest("Uma das cobranças de outro aluno não existe mais. Atualize a página.");
    const ledger = ledgers.get(studentId) ?? (await read(request, studentId));
    ledgers.set(studentId, ledger);
    const facts = goals.get(studentId)?.wanted ?? ledger;
    const { before, after } = receivedFor(facts, other);
    const wanted = {
      enrollments: facts.enrollments,
      charges: facts.charges.map((row) => (row.id === before.id ? after : row)),
    };
    goals.set(studentId, { studentId, wanted });
    changes.push({ studentId, id: before.id, before, after });
  }
  for (const { studentId, wanted } of goals.values())
    assertStillOwed(ledgers.get(studentId)!, wanted);
  return { goals: [...goals.values()], changes };
}

/** Both sides as the books have them, and not as they were sent. */
const settledOthers = (changes: OtherChange[], reached: Map<string, Facts>): OtherChange[] =>
  changes.map((change) => ({
    ...change,
    after:
      reached.get(change.studentId)?.charges.find(({ id }) => id === change.id) ?? change.after,
  }));

/** Someone new is only put on record when a charge is really in their name. */
async function payerFor({
  database,
  values: { payerId, newPayer },
  actor,
}: Request<SaveStudentLedgerInput>): Promise<string | undefined> {
  if (newPayer) {
    const payer = await resolvePayer({
      database,
      payer: { mode: "create", ...newPayer },
      staffUserId: actor.id,
    });
    return payer.id;
  }
  if (!payerId) return undefined;
  const known = await database.payer.findUnique({ where: { id: payerId }, select: { id: true } });
  if (!known) throw badRequest("O pagador escolhido não está mais no cadastro. Escolha outro.");
  return known.id;
}

/** Saves everything that was previewed, or nothing. */
export async function saveStudentLedger(
  request: Request<SaveStudentLedgerInput>,
): Promise<StudentLedger> {
  const { database, values, actor, now } = request;
  const { studentId, commandId, text } = values;
  const { ledger, repeated } = await begin(request);
  if (repeated) return ledger;
  const wanted = {
    enrollments: replaced(ledger.enrollments, values.enrollments),
    charges: replaced(ledger.charges, values.charges),
  };
  assertStillOwed(ledger, wanted);
  const others = await otherGoals(request);
  const payerId = await payerFor(request);
  const context = ledgerContext(database, { ...values, payerId, actor, now });
  const reached = await reachLedger(context, [{ studentId, wanted }, ...others.goals]);
  const change = factsChange(ledger, reached.get(studentId)!);
  await database.studentLedgerChange.create({
    data: {
      id: commandId,
      createdAt: now,
      studentId,
      text,
      actorId: actor.id,
      enrollments: json(change.enrollments),
      charges: json(change.charges),
      others: json(settledOthers(others.changes, reached)),
      books: json(context.sold),
    },
  });
  return read(request, studentId);
}

const touches = (change: LedgerChange, id: string): boolean =>
  change.charges.some((row) => row.id === id) || change.enrollments.some((row) => row.id === id);

/** What stands in the way of undoing one change alone, with the way out. */
function assertFlips(ledger: StudentLedger, change: LedgerChange): StudentLedger {
  const flipped = flipChange(ledger, change.id);
  const done = flipped.changes.find(({ id }) => id === change.id)!;
  const missing =
    change.charges.find((pair) => !done.charges.some(({ id }) => id === pair.id)) ??
    change.enrollments.find((pair) => !done.enrollments.some(({ id }) => id === pair.id));
  if (!missing) return flipped;
  const position = ledger.changes.findIndex(({ id }) => id === change.id);
  const later = ledger.changes
    .slice(position + 1)
    .findLast((row) => !row.undone && touches(row, missing.id));
  if (!later)
    throw conflict(
      "Uma parte desta alteração mudou depois, em outra tela. Ajuste a cobrança à mão.",
    );
  throw conflict(
    `Esta alteração não volta sozinha: “${later.text}” mudou a mesma cobrança depois. Desfaça essa primeiro ou volte para antes desta.`,
  );
}

function flipped(
  ledger: StudentLedger,
  { changeId, reach }: RevertStudentLedgerInput,
): { wanted: StudentLedger; changes: LedgerChange[] } {
  const position = ledger.changes.findIndex(({ id }) => id === changeId);
  const change = ledger.changes[position];
  if (!change) throw badRequest("Esta alteração não existe mais. Atualize a página.");
  if (reach === "ONLY") return { wanted: assertFlips(ledger, change), changes: [change] };
  const changes = ledger.changes.slice(position).filter(({ undone }) => !undone);
  let wanted = ledger;
  for (const row of changes.toReversed()) wanted = assertFlips(wanted, row);
  // The page previewed the same thing with the same function.
  const previewed = rewindTo(ledger, changeId);
  if (!sameFacts(wanted.charges, previewed.charges)) throw conflict(STALE);
  return { wanted, changes };
}

async function otherReversals(
  request: Request<RevertStudentLedgerInput>,
  changes: LedgerChange[],
): Promise<LedgerGoal[]> {
  const { database } = request;
  const stored = await database.studentLedgerChange.findMany({
    where: { id: { in: changes.map(({ id }) => id) } },
    orderBy: { position: "desc" },
    select: { others: true, undone: true },
  });
  const rows = stored.flatMap(({ others, undone }) =>
    otherChangesSchema.parse(others).map((row) => ({
      ...row,
      from: undone ? row.before : row.after,
      to: undone ? row.after : row.before,
    })),
  );
  await lockInstallments(database, sortStrings(rows.map(({ id }) => id)));
  const goals = new Map<string, LedgerGoal>();
  for (const { studentId, id, from, to } of rows) {
    const { enrollments, charges } =
      goals.get(studentId)?.wanted ?? (await read(request, studentId));
    if (
      !sameFacts(
        charges.find((row) => row.id === id),
        from,
      )
    )
      throw conflict(
        `${chargeTitle(from)}, de outro aluno e do mesmo pagamento, mudou depois. Nada foi desfeito: acerte primeiro no financeiro dele.`,
      );
    goals.set(studentId, {
      studentId,
      wanted: { enrollments, charges: charges.map((row) => (row.id === id ? to : row)) },
    });
  }
  return [...goals.values()];
}

/**
 * A charge can come back with late fee and interest told apart in another way, for the same sum.
 * The history then holds the charge as it is now, so that it can still be undone and redone.
 */
async function keepReached(
  { database, values }: Request<RevertStudentLedgerInput>,
  sides: { wanted: LedgerCharge[]; reached: LedgerCharge[] },
): Promise<void> {
  const reached = new Map(sides.reached.map((row) => [row.id, row]));
  const moved = sides.wanted.filter((row) => !sameFacts(row, reached.get(row.id)));
  if (moved.length === 0) return;
  const { changes } = await read({ database, now: new Date() }, values.studentId);
  const now = (side: LedgerCharge | null): LedgerCharge | null =>
    moved.some((row) => sameFacts(row, side)) ? reached.get(side!.id)! : side;
  for (const change of changes) {
    const charges = change.charges.map((pair) => ({
      ...pair,
      before: now(pair.before),
      after: now(pair.after),
    }));
    if (sameFacts(charges, change.charges)) continue;
    await database.studentLedgerChange.update({
      where: { id: change.id },
      data: { charges: json(charges) },
    });
  }
}

/** The books that the change sold go back, or are sold again. */
async function flipBooks(context: LedgerContext, change: LedgerChange): Promise<void> {
  const { database } = context;
  const { books: stored } = await database.studentLedgerChange.findUniqueOrThrow({
    where: { id: change.id },
    select: { books: true },
  });
  const books = readSoldBooks(stored);
  if (books.length === 0) return;
  if (!change.undone) return takeBackBooks(context, books);
  await database.studentLedgerChange.update({
    where: { id: change.id },
    data: { books: json(await sellAgain(context, books)) },
  });
}

/** Undoes a change or everything since it, or redoes one, with its part in other students. */
export async function revertStudentLedger(
  request: Request<RevertStudentLedgerInput>,
): Promise<StudentLedger> {
  const { database, values, actor, now } = request;
  const { studentId, commandId } = values;
  const { ledger, repeated } = await begin(request);
  if (repeated) return ledger;
  const { wanted, changes } = flipped(ledger, values);
  const [first] = changes;
  if (!first) throw badRequest("Esta alteração já foi desfeita.");
  const goals = await otherReversals(request, changes);
  const text = `${first.undone ? "Refeito" : "Desfeito"}: ${first.text}`;
  const context = ledgerContext(database, { studentId, actor, now, text });
  const redone = first.undone;
  // Before the charges come back, or the book would find itself already sold.
  if (redone) await flipBooks(context, first);
  const reached = await reachLedger(context, [
    { studentId, wanted: { enrollments: wanted.enrollments, charges: wanted.charges } },
    ...goals,
  ]);
  for (const change of redone ? [] : changes) await flipBooks(context, change);
  for (const { id, undone } of changes)
    await database.studentLedgerChange.update({ where: { id }, data: { undone: !undone } });
  await keepReached(request, { wanted: wanted.charges, reached: reached.get(studentId)!.charges });
  await database.studentLedgerCommand.update({
    where: { id: commandId },
    data: { changeIds: changes.map(({ id }) => id) },
  });
  return read(request, studentId);
}
