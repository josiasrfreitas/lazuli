import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { Prisma } from "@lazuli/db";
import {
  flipChange,
  rewindTo,
  sameFacts,
  withEndsUpToNext,
  withoutImported,
} from "@lazuli/domain/student-ledger";
import {
  z,
  ledgerChargeSchema,
  type LedgerChange,
  type LedgerCharge,
  type LedgerEnrollment,
  type RevertStudentLedgerInput,
  type SaveStudentLedgerInput,
  type StudentLedger,
  type StudentLedgerCommandInput,
} from "@lazuli/validators";
import { lockStudentContracts } from "../../students/lock.js";
import { badRequest, conflict } from "../../trpc/errors.js";
import { linkEntries, lockInstallments } from "./payment-store.js";
import { readClosed } from "./student-ledger-closing.js";
import { readSoldBooks, sellAgain, takeBackBooks } from "./student-ledger-books.js";
import { ledgerContext, type LedgerActor, type LedgerContext } from "./student-ledger-context.js";
import { chargeTitle, factsChange, movesSplit, type Facts } from "./student-ledger-facts.js";
import { assertStillOwed } from "./student-ledger-owed.js";
import { assertUnused, sheetAsStored } from "./student-ledger-sheet.js";
import { holdFormation } from "./student-ledger-sheet-classes.js";
import { assertReturned } from "./student-ledger-registration.js";
import { readWritten } from "./student-ledger-sheet-record.js";
import { assertTitled } from "./student-ledger-titles.js";
import { reachLedger, type LedgerGoal } from "./student-ledger-write.js";
import { riskSentence } from "./student-ledger-risk.js";
import { assertNewPerson, createPayer } from "./payers.js";
import { chargeVersion } from "./student-ledger-others.js";
import { readStudentLedger } from "./student-ledger.js";
import { dateBR, sortStrings, type FinanceDatabase } from "./shared.js";

export type Request<Values> = {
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
export const json = (value: object): Prisma.InputJsonValue => structuredClone(value);
type StoredAround = Pick<
  Prisma.StudentLedgerChangeUncheckedCreateInput,
  "closing" | "sheet" | "statusBefore" | "statusAfter"
>;
/** Ending and entering a class can both move the situation. */
function movedStatus({
  closed,
  written,
}: LedgerContext): Pick<StoredAround, "statusBefore" | "statusAfter"> {
  const [first, last] = [closed?.status ?? written?.status, written?.status ?? closed?.status];
  return first && last && first.before !== last.after
    ? { statusBefore: first.before, statusAfter: last.after }
    : { statusBefore: null, statusAfter: null };
}
/** What a save did around the charges. */
function aroundData(context: LedgerContext): StoredAround {
  const { closed, written } = context;
  return {
    ...(closed && { closing: json(closed.record) }),
    ...(written && { sheet: json(written) }),
    ...((closed ?? written) && movedStatus(context)),
  };
}
const read = (
  { database, now }: Pick<Request<never>, "database" | "now">,
  studentId: string,
): Promise<StudentLedger> => readStudentLedger(database, { studentId, now });

async function holdCommand(database: FinanceDatabase, commandId: string): Promise<void> {
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${commandId}, 0))`;
}

/** Whether a request was saved, once it is no longer running: for when its answer was lost. */
export async function studentLedgerCommand(
  database: FinanceDatabase,
  { studentId, commandId }: StudentLedgerCommandInput,
): Promise<{ saved: boolean }> {
  await holdCommand(database, commandId);
  const saved = await database.studentLedgerCommand.count({ where: { id: commandId, studentId } });
  return { saved: saved > 0 };
}

/**
 * One request at a time, and the same request only once: a repeated one finds the ledger as the
 * first left it. Then holds everything of the student that money depends on.
 */
async function begin(
  request: Request<{
    commandId: string;
    studentId: string;
    version: string;
    sheet?: SaveStudentLedgerInput["sheet"];
  }>,
  otherChargeIds: string[],
): Promise<{ ledger: StudentLedger; repeated: boolean }> {
  const { database, values, actor, now } = request;
  const { commandId, studentId } = values;
  await holdCommand(database, commandId);
  const fingerprint = createHash("sha256").update(JSON.stringify(values)).digest("hex");
  const done = await database.studentLedgerCommand.findUnique({ where: { id: commandId } });
  if (done) {
    if (done.fingerprint !== fingerprint)
      throw conflict(
        "Este pedido já foi usado com outros dados. Confira o financeiro e salve de novo.",
      );
    return { ledger: await read(request, studentId), repeated: true };
  }
  await holdFormation(request);
  const ledger = await holdLedger(request, otherChargeIds);
  await database.studentLedgerCommand.create({
    data: { id: commandId, createdAt: now, studentId, fingerprint, actorId: actor.id },
  });
  return { ledger, repeated: false };
}

/**
 * The ledger as it was seen, with everything its money depends on held until the end. Students
 * and then charges, always in the order of their ids and before anything is checked: two people
 * receiving from the same family wait for each other instead of crossing.
 */
export async function holdLedger(
  request: Request<{ studentId: string; version: string }>,
  otherChargeIds: string[] = [],
): Promise<StudentLedger> {
  const { database, values } = request;
  const { studentId, version } = values;
  const owners = await ownersOf(database, otherChargeIds);
  for (const id of sortStrings([...new Set([studentId, ...owners.values()])]))
    await lockStudentContracts(database, id);
  const { charges } = await read(request, studentId);
  const chargeIds = sortStrings([...charges.map(({ id }) => id), ...otherChargeIds]);
  await lockInstallments(database, chargeIds);
  const seen = await read(request, studentId);
  if (seen.version !== version) throw conflict(STALE);
  await linkEntries(database, chargeIds);
  return read(request, studentId);
}

export function replaced<T extends { id: string }>(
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

export async function ownersOf(
  database: FinanceDatabase,
  ids: string[],
): Promise<Map<string, string>> {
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

function assertReceivable(before: StudentLedger, after: Facts): void {
  assertStillOwed(before, after);
  assertTitled(before, after);
}
/** Other students' charges, already held, refused when they are not the ones seen. */
async function otherGoals(
  request: Request<SaveStudentLedgerInput>,
): Promise<{ goals: LedgerGoal[]; changes: OtherChange[] }> {
  const { database, values } = request;
  const others = values.others ?? [];
  if (others.length === 0) return { goals: [], changes: [] };
  const owners = await ownersOf(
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
    assertReceivable(ledgers.get(studentId)!, wanted);
  return { goals: [...goals.values()], changes };
}

/** Another student's charge is received here only when somebody who pays for this one owes it. */
async function assertFamily(
  { database, values }: Request<SaveStudentLedgerInput>,
  { charges, details }: StudentLedger,
): Promise<void> {
  const others = (values.others ?? []).map(({ chargeId }) => chargeId);
  if (others.length === 0) return;
  const paidBy = async (ids: string[]): Promise<Set<string | null>> => {
    const rows = await database.installment.findMany({
      where: { id: { in: ids } },
      select: { order: { select: { payerId: true, contract: { select: { payerId: true } } } } },
    });
    return new Set(rows.map(({ order }) => order.contract?.payerId ?? order.payerId));
  };
  const own = await paidBy(charges.map(({ id }) => id));
  if (details.payer) own.add(details.payer.id);
  for (const payer of await paidBy(others))
    if (!own.has(payer))
      throw badRequest(
        "Uma das cobranças é de outro pagador. Nada foi salvo; registre esse recebimento no financeiro daquele aluno.",
      );
}

/** Both sides as the books have them, and not as they were sent. */
const settledOthers = (changes: OtherChange[], reached: Map<string, Facts>): OtherChange[] =>
  changes.map((change) => ({
    ...change,
    after:
      reached.get(change.studentId)?.charges.find(({ id }) => id === change.id) ?? change.after,
  }));

/** Someone new is put on record together with a charge in their name, or not at all. */
async function payerFor({
  database,
  values: { payerId, newPayer, payerIsAnother },
  actor,
  now,
}: Request<SaveStudentLedgerInput>): Promise<string | undefined> {
  if (newPayer) {
    if (!payerIsAnother) await assertNewPerson(database, newPayer);
    const payer = await createPayer({
      database,
      values: newPayer,
      staffUserId: actor.id,
      // The same instant as the change, which tells who it put on record.
      createdAt: now,
    });
    return payer.id;
  }
  if (!payerId) return undefined;
  const known = await database.payer.findUnique({ where: { id: payerId }, select: { id: true } });
  if (!known) throw badRequest("O pagador escolhido não está mais no cadastro. Escolha outro.");
  return known.id;
}

/** Late fee and interest moved from one to the other have to be on the books as they were sent. */
function assertSplits(put: LedgerCharge[], sides: { before: Facts; reached: Facts }): void {
  const before = new Map(sides.before.charges.map((row) => [row.id, row]));
  const reached = new Map(sides.reached.charges.map((row) => [row.id, row]));
  const missed = put.find(
    (charge) =>
      movesSplit(before.get(charge.id) ?? null, charge) &&
      movesSplit(reached.get(charge.id) ?? null, charge),
  );
  if (missed)
    throw conflict(
      `Nada foi salvo: ${chargeTitle(missed)} tem outros lançamentos que não deixam mudar só a divisão entre multa e juros. Retire o recebimento e lance de novo.`,
    );
}

async function assertPayerUsed(database: FinanceDatabase, payerId: string): Promise<void> {
  const order = await database.order.findFirst({ where: { payerId }, select: { id: true } });
  if (!order && (await database.contract.count({ where: { payerId } })) === 0)
    throw badRequest(
      "Nenhuma cobrança nova nem contrato ficou com este pagador, e ele não foi cadastrado. Lance uma cobrança para ele.",
    );
}

/** Saves everything that was previewed, or nothing. */
export async function saveStudentLedger(
  request: Request<SaveStudentLedgerInput>,
): Promise<StudentLedger> {
  const { database, values, actor, now } = request;
  const { studentId, commandId } = values;
  const text = riskSentence(values);
  const { ledger, repeated } = await begin(
    request,
    (values.others ?? []).map(({ chargeId }) => chargeId),
  );
  if (repeated) return ledger;
  const sent = withoutImported(
    {
      enrollments: sheetAsStored(replaced(ledger.enrollments, values.enrollments), values.sheet),
      charges: replaced(ledger.charges, values.charges),
    },
    ledger,
  );
  // A period typed on the sheet is refused with the reason; one the charges took along just stops.
  const wanted = values.sheet ? sent : withEndsUpToNext(ledger, sent);
  assertStillOwed(ledger, wanted);
  assertTitled(ledger, { enrollments: wanted.enrollments, charges: values.charges.put });
  const others = await otherGoals(request);
  await assertFamily(request, ledger);
  const payerId = await payerFor(request);
  const context = ledgerContext(database, { ...values, payerId, actor, now, onePayer: true });
  const reached = await reachLedger(context, [{ studentId, wanted }, ...others.goals]);
  assertSplits(values.charges.put, { before: ledger, reached: reached.get(studentId)! });
  if (values.newPayer && payerId) await assertPayerUsed(database, payerId);
  const change = factsChange(ledger, reached.get(studentId)!);
  await database.studentLedgerChange.create({
    data: {
      id: commandId,
      createdAt: now,
      studentId,
      text,
      discountReason: values.discountReason ?? null,
      actorId: actor.id,
      enrollments: json(change.enrollments),
      charges: json(change.charges),
      others: json(settledOthers(others.changes, reached)),
      ...aroundData(context),
      books: json(context.sold),
    },
  });
  return read(request, studentId);
}

const touches = (change: LedgerChange, id: string): boolean =>
  change.charges.some((row) => row.id === id) || change.enrollments.some((row) => row.id === id);

function riskDone({ risk }: LedgerEnrollment, { undone }: LedgerChange): string {
  const done = risk
    ? "O risco já foi sinalizado na Formação de turmas."
    : "O sinal de risco já foi tirado na Formação de turmas.";
  return `${done} Não há o que ${undone ? "refazer" : "desfazer"}.`;
}

/** Why an enrollment that another screen changed cannot be taken back. */
function changedElsewhere(
  ledger: StudentLedger,
  { change, id }: { change: LedgerChange; id: string },
): string {
  const { before, after } = change.enrollments.find((pair) => pair.id === id)!;
  const wanted = change.undone ? after : before;
  const now = ledger.enrollments.find((row) => row.id === id);
  if (!wanted && now)
    return "A matrícula que ficou no lugar ganhou contrato ou outros dados em outra tela. Tire o que foi posto nela e desfaça de novo.";
  const riskOnly = before && after && sameFacts({ ...before, risk: after.risk }, after);
  if (!riskOnly || !now || now.risk !== wanted?.risk)
    return "Esta matrícula mudou depois, em outra tela. Ajuste a matrícula à mão.";
  return riskDone(now, change);
}

type Edit = NonNullable<StudentLedger["details"]["contractEdits"]>[number];
const editsSince = ({ details }: StudentLedger, change: LedgerChange): Edit[] =>
  (details.contractEdits ?? []).filter(({ at }) => at > change.at);

const isEdited = (left: LedgerCharge, now: LedgerCharge | undefined): boolean =>
  !now || now.due !== left.due || now.cents !== left.cents || now.canceled !== left.canceled;

/** Why a charge that no change of the list moved cannot be taken back, and what to do instead. */
function chargeChanged(
  ledger: StudentLedger,
  { change, id }: { change: LedgerChange; id: string },
): string {
  const { before, after } = change.charges.find((pair) => pair.id === id)!;
  const left = change.undone ? before : after;
  const now = ledger.charges.find((row) => row.id === id);
  const edit = editsSince(ledger, change).findLast(
    ({ enrollmentId }) => enrollmentId === left?.enrollmentId,
  );
  if (!edit || !left || !isEdited(left, now))
    return `Uma parte desta alteração mudou depois, em outra tela. Nada foi ${change.undone ? "refeito" : "desfeito"}: ajuste direto na cobrança.`;
  const deed = now && !now.canceled ? "alterada" : "retirada";
  const way =
    deed === "alterada"
      ? "mude direto na cobrança"
      : "se ela ainda for devida, lance uma cobrança nova";
  return `${chargeTitle(left)} foi ${deed} em Editar contrato em ${dateBR(edit.on)}, depois desta alteração. Nada foi ${change.undone ? "refeito" : "desfeito"}: ${way}.`;
}

/** What stands in the way of undoing one change alone, with the way out. */
function assertFlips(ledger: StudentLedger, change: LedgerChange): StudentLedger {
  const flipped = flipChange(ledger, change.id);
  const done = flipped.changes.find(({ id }) => id === change.id)!;
  const charge = change.charges.find((pair) => !done.charges.some(({ id }) => id === pair.id));
  const missing =
    charge ?? change.enrollments.find((pair) => !done.enrollments.some(({ id }) => id === pair.id));
  if (!missing) return flipped;
  const position = ledger.changes.findIndex(({ id }) => id === change.id);
  const later = ledger.changes
    .slice(position + 1)
    .findLast((row) => !row.undone && touches(row, missing.id));
  const negotiated = ledger.details.agreements.find(
    (row) => row.chargeId === charge?.id && row.negotiation && !row.undone && row.at > change.at,
  );
  if (!later && negotiated)
    throw conflict(
      `Esta cobrança foi negociada em ${dateBR(negotiated.on)}, depois desta alteração. Em Ver mudanças, desfaça primeiro a negociação.`,
    );
  if (!later)
    throw conflict(
      charge
        ? chargeChanged(ledger, { change, id: missing.id })
        : changedElsewhere(ledger, { change, id: missing.id }),
    );
  throw conflict(
    `Esta alteração não volta sozinha: “${later.text}” mudou a mesma ${charge ? "cobrança" : "matrícula"} depois. Desfaça essa primeiro ou volte para antes desta.`,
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

/** What each of these changes did around the charges, the newest first. */
async function aroundOf(
  database: FinanceDatabase,
  changes: LedgerChange[],
): Promise<LedgerContext["undoing"]> {
  const rows = await database.studentLedgerChange.findMany({
    where: { id: { in: changes.map(({ id }) => id) } },
    orderBy: { position: "desc" },
    select: { closing: true, sheet: true, statusBefore: true, statusAfter: true },
  });
  return rows.map((row) => ({
    closed: row.closing ? readClosed({ ...row, closing: row.closing }) : null,
    sheet: row.sheet ? readWritten(row.sheet) : null,
  }));
}

/** The other students' charges in this change and in the ones after it. */
async function othersSince({
  database,
  values,
}: Request<RevertStudentLedgerInput>): Promise<string[]> {
  const { studentId, changeId } = values;
  const change = await database.studentLedgerChange.findFirst({
    where: { id: changeId, studentId },
    select: { position: true },
  });
  if (!change) return [];
  const rows = await database.studentLedgerChange.findMany({
    where: { studentId, position: { gte: change.position } },
    select: { others: true },
  });
  return [
    ...new Set(rows.flatMap(({ others }) => otherChangesSchema.parse(others).map(({ id }) => id))),
  ];
}

async function soldBy(database: FinanceDatabase, changes: LedgerChange[]): Promise<string[]> {
  const rows = await database.studentLedgerChange.findMany({
    where: { id: { in: changes.map(({ id }) => id) } },
    select: { books: true },
  });
  return rows.flatMap(({ books }) => readSoldBooks(books).map(({ orderId }) => orderId));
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

/** Ending or entering again may do it in another way, and undoing it later follows the last one. */
async function keepAround(context: LedgerContext, changeId: string): Promise<void> {
  if (context.closed ?? context.written)
    await context.database.studentLedgerChange.update({
      where: { id: changeId },
      data: aroundData(context),
    });
}

/** The preview is still held to the books; after an edition the refusal also says the way out. */
async function reachedAgain(
  context: LedgerContext,
  { goals, now, change }: { goals: LedgerGoal[]; now: StudentLedger; change: LedgerChange },
): Promise<Map<string, Facts>> {
  try {
    const all = await reachLedger(context, goals);
    await assertReturned(context, { now, reached: all.get(context.studentId)!, change });
    return all;
  } catch (error) {
    const edit = editsSince(now, change).findLast(({ terms }) => terms);
    if (!edit || !(error instanceof TRPCError) || error.code !== "CONFLICT") throw error;
    throw conflict(
      `As condições do contrato mudaram em ${dateBR(edit.on)}, depois desta alteração, e a conta não volta sozinha. Ajuste direto na cobrança. ${error.message}`,
    );
  }
}

/** One change done again is written as it was; undoing carries what each one did around. */
function contextAgain(
  { database, values, actor, now }: Request<RevertStudentLedgerInput>,
  { first, around }: { first: LedgerChange; around: LedgerContext["undoing"] },
): LedgerContext {
  const { studentId, commandId } = values;
  const [last] = around;
  return ledgerContext(database, {
    studentId,
    commandId,
    actor,
    now,
    text: `${first.undone ? "Refeito" : "Desfeito"}: ${first.text}`,
    risks: null,
    reverting: true,
    ...(first.undone
      ? {
          closing: last?.closed?.record.closing,
          sheet: last?.sheet?.input,
          payerId: last?.sheet?.payerId ?? undefined,
        }
      : { undoing: around }),
  });
}

/** Undoes a change or everything since it, or redoes one, with its part in other students. */
export async function revertStudentLedger(
  request: Request<RevertStudentLedgerInput>,
): Promise<StudentLedger> {
  const { database, values } = request;
  const { studentId, commandId } = values;
  const { ledger, repeated } = await begin(request, await othersSince(request));
  if (repeated) return ledger;
  const { wanted, changes } = flipped(ledger, values);
  const [first] = changes;
  if (!first) throw badRequest("Esta alteração já foi desfeita.");
  const goals = await otherReversals(request, changes);
  const around = await aroundOf(database, changes);
  const redone = first.undone;
  const context = contextAgain(request, { first, around });
  if (!redone)
    await assertUnused(context, { wanted, soldOrderIds: await soldBy(database, changes) });
  // Before the charges come back, or the book would find itself already sold.
  if (redone) await flipBooks(context, first);
  const reached = await reachedAgain(context, {
    goals: [
      { studentId, wanted: { enrollments: wanted.enrollments, charges: wanted.charges } },
      ...goals,
    ],
    now: ledger,
    change: first,
  });
  await keepAround(context, first.id);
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
