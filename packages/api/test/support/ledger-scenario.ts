import { randomUUID } from "node:crypto";
import { db } from "@lazuli/db";
import {
  accountOf,
  expectedOn,
  readReceipt,
  withReceipt,
  type ReceiptAnswer,
} from "@lazuli/domain/student-ledger";
import {
  revertStudentLedgerInputSchema,
  saveStudentLedgerInputSchema,
  studentLedgerSchema,
  type LedgerCharge,
  type LedgerEnrollment,
  type SaveStudentLedgerInput,
  type StudentLedger,
} from "@lazuli/validators";
import { now, type Scene } from "./restructure-scenario.js";

type Extra = Partial<
  Omit<SaveStudentLedgerInput, "studentId" | "version" | "enrollments" | "charges" | "books">
> & { books?: AskedBook[] };
/** The finance page without a screen: previews with the page's own rules and saves the result. */
export type LedgerPage = {
  studentId: string;
  ledger: StudentLedger;
  charge: (id: string) => LedgerCharge;
  reload: () => Promise<StudentLedger>;
  save: (wanted: Facts, extra?: Extra) => Promise<StudentLedger>;
  change: (id: string, change: Partial<LedgerCharge>) => Promise<StudentLedger>;
  /** The server's own answer to a corrected or removed receipt, leaving nothing behind. */
  preview: (input: Correction) => Promise<StudentLedger>;
  revert: (changeId: string, reach?: "ONLY" | "SINCE") => Promise<StudentLedger>;
  receive: (input: Received, extra?: Extra) => Promise<string>;
  paid: (input: Received) => { wanted: Facts; receiptId: string };
};
type SeenBook = NonNullable<SaveStudentLedgerInput["books"]>[number];
/** The books of a save; one whose price nobody told was seen without any. */
type AskedBook = Omit<SeenBook, "seenPriceCents"> & Partial<Pick<SeenBook, "seenPriceCents">>;
type Facts = { enrollments: LedgerEnrollment[]; charges: LedgerCharge[] };
export type Correction = { id: string; change: Partial<LedgerCharge>; extra?: Extra };
type Received = {
  id: string;
  on: string;
  cents: number;
  answer?: ReceiptAnswer;
  lateFee?: number;
  method?: string | null;
  /** Of the one-off discount that `forgive` gives; null leaves it without one. */
  title?: string | null;
};
const actorName = "Financeiro";

const part = <T extends { id: string }>(
  before: T[],
  after: T[],
): { put: T[]; remove: string[] } => ({
  put: after.filter((row) => !before.includes(row)),
  remove: before.filter(({ id }) => !after.some((row) => row.id === id)).map(({ id }) => id),
});

function request(
  { studentId, ledger }: LedgerPage,
  { wanted, extra }: { wanted: Facts; extra: Extra },
): SaveStudentLedgerInput {
  return saveStudentLedgerInputSchema.parse({
    commandId: randomUUID(),
    text: "Alteração de teste",
    ...extra,
    ...(extra.books && { books: extra.books.map((book) => ({ seenPriceCents: null, ...book })) }),
    studentId,
    version: ledger.version,
    enrollments: part(ledger.enrollments, wanted.enrollments),
    charges: part(ledger.charges, wanted.charges),
  });
}

function receiptPreview(
  ledger: StudentLedger,
  input: Received,
): { wanted: Facts; receiptId: string } {
  const receiptId = randomUUID();
  const charge = ledger.charges.find(({ id }) => id === input.id)!;
  const expected = expectedOn(accountOf(ledger, charge), input.on);
  const reading = readReceipt({
    expected,
    received: input.cents,
    typedFee: input.lateFee ?? null,
    withoutFees: input.answer === "next" || input.answer === "keep",
  });
  const title = input.title === undefined ? "Acerto de teste" : input.title;
  const wanted = withReceipt(ledger, {
    charge,
    ...(input.answer === "forgive" && title !== null && { forgivenTitle: title }),
    id: receiptId,
    on: input.on,
    cents: input.cents,
    method: input.method === undefined ? "PIX" : input.method,
    reading,
    expected,
    answer: input.answer ?? reading.answers[0] ?? null,
    agreeFrom: null,
    apart: { id: randomUUID(), description: "Multa e juros" },
  });
  return {
    receiptId,
    wanted: {
      enrollments: wanted.enrollments,
      charges: wanted.charges.map((row) => ({ ...row, extended: row.extended ?? null })),
    },
  };
}

export async function ledgerPage(scene: Scene, studentId?: string): Promise<LedgerPage> {
  const { service, tx, contractId } = scene;
  const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  const student = studentId ?? contract.studentId;
  const load = async (): Promise<StudentLedger> =>
    studentLedgerSchema.parse(await service.studentLedger({ studentId: student, now }));
  const page: LedgerPage = {
    studentId: student,
    ledger: await load(),
    charge: (id) => page.ledger.charges.find((row) => row.id === id)!,
    reload: async () => (page.ledger = await load()),
    save: async (wanted, extra = {}) => {
      const saved = await service.saveStudentLedger(request(page, { wanted, extra }), {
        actorName,
        now,
      });
      return (page.ledger = studentLedgerSchema.parse(saved));
    },
    change: (id, change) =>
      page.save({
        enrollments: page.ledger.enrollments,
        charges: page.ledger.charges.map((row) => (row.id === id ? { ...row, ...change } : row)),
      }),
    preview: async ({ id, change, extra = {} }) => {
      const { enrollments, charges } = page.ledger;
      const wanted = {
        enrollments,
        charges: charges.map((row) => (row.id === id ? { ...row, ...change } : row)),
      };
      await tx.$executeRaw`SAVEPOINT preview`;
      try {
        return studentLedgerSchema.parse(
          await service.previewStudentLedger(request(page, { wanted, extra }), { actorName, now }),
        );
      } finally {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT preview`;
      }
    },
    revert: async (changeId, reach = "ONLY") => {
      const values = revertStudentLedgerInputSchema.parse({
        studentId: student,
        commandId: randomUUID(),
        version: page.ledger.version,
        changeId,
        reach,
      });
      const saved = await service.revertStudentLedger(values, { actorName, now });
      return (page.ledger = studentLedgerSchema.parse(saved));
    },
    paid: (input) => receiptPreview(page.ledger, input),
    receive: async (input, extra) => {
      const { wanted, receiptId } = receiptPreview(page.ledger, input);
      await page.save(wanted, extra);
      return receiptId;
    },
  };
  return page;
}

/** A charge typed on the page, before it is saved. */
export function newCharge(change: Partial<LedgerCharge>): LedgerCharge {
  return {
    id: randomUUID(),
    kind: "OTHER",
    description: "Prova internacional",
    enrollmentId: null,
    due: "2026-03-10",
    cents: 9_000,
    own: {},
    credits: [],
    receipts: [],
    settled: null,
    extended: null,
    canceled: false,
    past: false,
    ...change,
  };
}

/** Another student with one open charge, of the same payer unless told otherwise. */
export async function sibling(
  scene: Pick<Scene, "tx" | "payerId">,
): Promise<{ studentId: string; chargeId: string }> {
  const student = await scene.tx.student.create({ data: { fullName: "Outro Aluno" } });
  const order = await scene.tx.order.create({
    data: {
      payerId: scene.payerId,
      kind: "OTHER",
      principalAmountCents: 8_000,
      startDate: new Date("2026-02-10"),
      dueDay: 10,
      installmentCount: 1,
      beneficiaries: { create: { studentId: student.id } },
      installments: {
        create: { sequenceNumber: 1, amountCents: 8_000, dueDate: new Date("2026-02-10") },
      },
    },
    include: { installments: true },
  });
  return { studentId: student.id, chargeId: order.installments[0]!.id };
}

/** What the page wrote for the students of a test that commits its data. */
export async function cleanStudentLedgers(prefix: string): Promise<void> {
  const students = await db.student.findMany({
    where: {
      OR: [
        { fullName: { startsWith: prefix } },
        { contracts: { some: { payer: { name: { startsWith: prefix } } } } },
      ],
    },
    select: { id: true },
  });
  const where = { studentId: { in: students.map(({ id }) => id) } };
  await db.studentLedgerChange.deleteMany({ where });
  await db.studentLedgerCommand.deleteMany({ where });
  // The period that a save writes down for whoever only had the contract.
  await db.contract.updateMany({ where, data: { registrationId: null } });
  await db.order.updateMany({ where: { registration: where }, data: { registrationId: null } });
  await db.registrationEnrollment.deleteMany({ where: { registration: where } });
  await db.registration.deleteMany({ where });
}
