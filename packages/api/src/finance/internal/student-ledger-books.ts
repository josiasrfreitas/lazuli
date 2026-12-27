import type { Prisma } from "@lazuli/db";
import { studentMaterialSaleWhere } from "@lazuli/db/material-purchases";
import { saoPauloDateOnly } from "@lazuli/domain";
import {
  z,
  type ContractMaterialInput,
  type LedgerCharge,
  type LedgerEnrollment,
} from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import {
  claimPlannedBooks,
  materialCatalogScope,
  materialCreateData,
} from "./contract-materials.js";
import { lockMaterialSales } from "./material-resale.js";
import { readMaterialPrice } from "./settings.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { chargeTitle, type Facts } from "./student-ledger-facts.js";
import { createLedgerOrder, NO_LINK } from "./student-ledger-orders.js";
import { linkOf, recordEnrollment } from "./student-ledger-registration.js";
import { dateBR } from "./shared.js";

/** The line of the contract's list of books that a sale filled, to be emptied when it goes back. */
const slotSchema = z
  .object({ contractId: z.string().uuid(), semester: z.number().int(), created: z.boolean() })
  .strict();
const soldBooksSchema = z.array(
  z
    .object({
      orderId: z.string().uuid(),
      stageId: z.string().uuid(),
      contractId: z.string().uuid().nullable(),
      slot: slotSchema.nullable(),
      /** The sales of the same book that stood when this one was confirmed. */
      soldBefore: z.array(z.string().uuid()).default([]),
    })
    .strict(),
);
export type SoldBook = z.infer<typeof soldBooksSchema>[number];
type Asked = LedgerContext["books"][number];
type Slot = SoldBook["slot"];
type Sale = { id: string; contractId: string | null; on: string };

const FULL_PCT = 100;
const BOOK_REPEATED = "O mesmo livro aparece duas vezes. Atualize a página e tente de novo.";

export const readSoldBooks = (value: Prisma.JsonValue): SoldBook[] => soldBooksSchema.parse(value);

/** The student's standing sales of the book, newest first, held until the end. */
async function salesOf(
  { database, studentId }: LedgerContext,
  stageId: string,
): Promise<[Sale, ...Sale[]] | []> {
  await lockMaterialSales(database, studentId);
  const rows = await database.materialOrder.findMany({
    where: {
      AND: [
        studentMaterialSaleWhere([studentId]),
        { OR: [{ stageId }, { items: { some: { stageId } } }] },
      ],
    },
    orderBy: [{ order: { createdAt: "desc" } }, { orderId: "asc" }],
    select: { order: { select: { id: true, contractId: true, createdAt: true } } },
  });
  const [newest, ...older] = rows.map(({ order: { id, contractId, createdAt } }) => ({
    id,
    contractId,
    on: saoPauloDateOnly(createdAt),
  }));
  return newest ? [newest, ...older] : [];
}

const alreadySold = async (
  { database }: LedgerContext,
  { stageId, on }: { stageId: string; on: string },
): Promise<string> => {
  const stage = await database.stage.findUnique({
    where: { id: stageId },
    select: { name: true },
  });
  return `O livro ${stage?.name ?? "escolhido"} já foi vendido para este aluno em ${dateBR(on)}.`;
};

/** Another copy is sold only by who saw the last sale and confirmed it. */
async function assertConfirmed(
  context: LedgerContext,
  { book, sales }: { book: Asked; sales: Sale[] },
): Promise<void> {
  const [newest] = sales;
  if (!newest || newest.id === book.soldBeforeId) return;
  const sold = await alreadySold(context, { stageId: book.stageId, on: newest.on });
  throw badRequest(`${sold} Para vender outro, confirme que é mais um.`);
}

const booksRecorded = async ({ database, studentId }: LedgerContext): Promise<SoldBook[]> => {
  const changes = await database.studentLedgerChange.findMany({
    where: { studentId },
    select: { books: true },
  });
  return changes.flatMap(({ books }) => readSoldBooks(books));
};

const agreedMaterial = (
  stageId: string,
  input: Pick<ContractMaterialInput, "category" | "expectedTotalCents"> &
    Partial<ContractMaterialInput>,
): ContractMaterialInput => ({
  stageIds: [stageId],
  payment: "CASH",
  installmentCount: 1,
  quoteVersion: "AGREED_PRICE",
  schedule: [],
  ...input,
});

/** Fills the contract's list of books as any sale does; the price typed here is the agreed one. */
async function claimSlot(
  { database }: LedgerContext,
  input: { contractId: string | null; stageId: string },
): Promise<Slot> {
  const { contractId, stageId } = input;
  if (!contractId) return null;
  const read = (): Promise<{ semester: number; stageId: string | null }[]> =>
    database.contractBook.findMany({
      where: { contractId },
      orderBy: { semester: "asc" },
      select: { semester: true, stageId: true },
    });
  const before = await read();
  await claimPlannedBooks(database, {
    values: {
      contractId,
      material: agreedMaterial(stageId, { category: "ADULT", expectedTotalCents: 0 }),
    },
    slots: await database.contractBook.findMany({
      where: { contractId },
      orderBy: { semester: "asc" },
    }),
    finished: true,
  });
  const agreed = await read();
  const filled = agreed.find((row) => row.stageId === stageId);
  const known = before.find((row) => row.semester === filled?.semester);
  if (!filled || known?.stageId === stageId) return null;
  return { contractId, semester: filled.semester, created: known === undefined };
}

/**
 * A contract lists a book once, however many copies it sold. The other copies share the line of
 * the first, and it is emptied with the last of them.
 */
async function slotFor(
  context: LedgerContext,
  { contractId, stageId, sales }: { contractId: string | null; stageId: string; sales: Sale[] },
): Promise<Slot> {
  const shared = sales.filter((sale) => contractId && sale.contractId === contractId);
  if (shared.length === 0) return claimSlot(context, { contractId, stageId });
  const recorded = await booksRecorded(context);
  return (
    recorded.find(
      (row) => row.slot && row.stageId === stageId && shared.some(({ id }) => id === row.orderId),
    )?.slot ?? null
  );
}

async function freeSlot(
  context: LedgerContext,
  { slot, stageId, orderId }: SoldBook,
): Promise<void> {
  if (!slot) return;
  const { database } = context;
  const sales = await salesOf(context, stageId);
  if (sales.some((sale) => sale.id !== orderId && sale.contractId === slot.contractId)) return;
  const { contractId, semester, created } = slot;
  const where = { contractId, semester, stageId };
  await (created
    ? database.contractBook.deleteMany({ where })
    : database.contractBook.updateMany({ where, data: { stageId: null } }));
}

/** The new charges of one book: of the same enrollment, and of no other book. */
function chargesOf(book: Asked, fresh: ReadonlyMap<string, LedgerCharge>): LedgerCharge[] {
  const charges = book.chargeIds.map((id) => fresh.get(id));
  const known = charges.filter((row) => row?.kind === "MATERIAL") as LedgerCharge[];
  if (known.length < charges.length)
    throw badRequest(
      "O livro precisa das cobranças novas dele. Atualize a página e tente de novo.",
    );
  const [first] = known;
  if (known.some((row) => row.enrollmentId !== first?.enrollmentId))
    throw badRequest(`${chargeTitle(first!)}: as parcelas do livro são de uma matrícula só.`);
  return known.toSorted((left, right) => left.due.localeCompare(right.due));
}

async function materialOf(
  { database }: LedgerContext,
  { book, cents }: { book: Asked; cents: number },
): Promise<Prisma.MaterialOrderCreateWithoutOrderInput> {
  const stage = await database.stage.findFirst({
    where: { ...materialCatalogScope, id: book.stageId },
    select: {
      id: true,
      name: true,
      internalCode: true,
      track: { select: { ageGroup: true } },
    },
  });
  if (!stage) throw badRequest("Este livro não está mais no catálogo. Escolha outro.");
  const child = stage.track.ageGroup === "CHILD";
  const prices = await readMaterialPrice(database);
  const school = prices?.[child ? "child" : "adult"].cashCents ?? 0;
  const listed = school > 0 ? school : cents;
  const free = cents === 0;
  return materialCreateData({
    orderedStages: [stage],
    material: agreedMaterial(stage.id, {
      category: child ? "CHILD" : "ADULT",
      expectedTotalCents: cents,
      ...(!free && cents !== listed && { priceOverrideCents: cents }),
      ...(free && { scholarshipPct: FULL_PCT, scholarshipAgreement: book.scholarshipAgreement }),
    }),
    quote: { cashCents: listed, totalCents: listed },
    cash: true,
    cardFeePct: 0,
  });
}

async function sellBook(
  context: LedgerContext,
  input: {
    book: Asked;
    fresh: ReadonlyMap<string, LedgerCharge>;
    enrollments: LedgerEnrollment[];
    payerId: string | undefined;
  },
): Promise<SoldBook> {
  const { book, fresh, enrollments, payerId } = input;
  const { stageId } = book;
  const charges = chargesOf(book, fresh);
  const enrollmentId = charges[0] ? charges[0].enrollmentId : (book.enrollmentId ?? null);
  const enrollment = enrollments.find(({ id }) => id === enrollmentId);
  if (enrollment) await recordEnrollment(context, enrollment);
  const link = enrollmentId ? await linkOf(context, enrollmentId) : NO_LINK;
  const sales = await salesOf(context, stageId);
  await assertConfirmed(context, { book, sales });
  const cents = charges.reduce((sum, row) => sum + row.cents, 0);
  const material = await materialOf(context, { book, cents });
  const slot = await slotFor(context, { contractId: link.contractId, stageId, sales });
  const orderId = await createLedgerOrder(context, {
    kind: "MATERIAL",
    description: null,
    link,
    payerId,
    due: charges[0]?.due ?? context.today,
    cents,
    count: charges.length,
    material,
  });
  for (const { id } of charges) context.orders.set(id, orderId);
  const soldBefore = sales.map(({ id }) => id);
  return { orderId, stageId, contractId: link.contractId, slot, soldBefore };
}

/**
 * Sells the catalog books of this save. Their charges are created right after, inside the order
 * left here for them; a free one has no charge and counts as acquired by itself.
 */
export async function sellBooks(
  context: LedgerContext,
  input: { now: Facts; wanted: Facts; payerId: string | undefined },
): Promise<void> {
  const { now, wanted, payerId } = input;
  const known = new Set(now.charges.map(({ id }) => id));
  const fresh = new Map(
    wanted.charges.filter(({ id }) => !known.has(id)).map((row) => [row.id, row]),
  );
  const asked = context.books.flatMap(({ chargeIds }) => chargeIds);
  if (new Set(asked).size < asked.length) throw badRequest(BOOK_REPEATED);
  for (const book of context.books)
    context.sold.push(
      await sellBook(context, { book, fresh, payerId, enrollments: wanted.enrollments }),
    );
}

/** Undoing takes the sale and its place in the contract; its charges leave with the others. */
export async function takeBackBooks(context: LedgerContext, books: SoldBook[]): Promise<void> {
  const { database, actor, now } = context;
  for (const book of books) await freeSlot(context, book);
  await database.order.updateMany({
    where: { id: { in: books.map(({ orderId }) => orderId) }, deletedAt: null },
    data: { deletedAt: now, updatedById: actor.id },
  });
}

/** Two copies were confirmed when one of them was sold with the other in sight. */
async function assertStillConfirmed(
  context: LedgerContext,
  { book, sales }: { book: SoldBook; sales: Sale[] },
): Promise<void> {
  if (sales.length === 0) return;
  const recorded = await booksRecorded(context);
  const after = new Set(
    recorded
      .filter(({ soldBefore }) => soldBefore.includes(book.orderId))
      .map(({ orderId }) => orderId),
  );
  const unseen = sales.find(({ id }) => !after.has(id) && !book.soldBefore.includes(id));
  if (!unseen) return;
  const sold = await alreadySold(context, { stageId: book.stageId, on: unseen.on });
  throw badRequest(
    `${sold} Refazer venderia outro sem ninguém confirmar. Se for mais um, use “Lançar cobrança”.`,
  );
}

/** Redoing sells it again, unless it was sold another way in the meantime. */
export async function sellAgain(context: LedgerContext, books: SoldBook[]): Promise<SoldBook[]> {
  const { database, actor } = context;
  const sold: SoldBook[] = [];
  for (const book of books) {
    const sales = await salesOf(context, book.stageId);
    await assertStillConfirmed(context, { book, sales });
    sold.push({ ...book, slot: await slotFor(context, { ...book, sales }) });
    await database.order.update({
      where: { id: book.orderId },
      data: { deletedAt: null, updatedById: actor.id },
    });
  }
  return sold;
}
