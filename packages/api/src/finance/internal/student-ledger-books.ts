import { TRPCError } from "@trpc/server";
import type { Prisma } from "@lazuli/db";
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
import { assertBooksNotSold } from "./material-resale.js";
import { readMaterialPrice } from "./settings.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { chargeTitle, type Facts } from "./student-ledger-facts.js";
import { createLedgerOrder, NO_LINK } from "./student-ledger-orders.js";
import { linkOf, recordEnrollment } from "./student-ledger-registration.js";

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
    })
    .strict(),
);
export type SoldBook = z.infer<typeof soldBooksSchema>[number];
type Asked = LedgerContext["books"][number];
type Slot = SoldBook["slot"];

const FULL_PCT = 100;
const BOOK_REPEATED = "O mesmo livro aparece duas vezes. Atualize a página e tente de novo.";

export const readSoldBooks = (value: Prisma.JsonValue): SoldBook[] => soldBooksSchema.parse(value);

/** The same rule and words of every other sale, but nothing here became stale. */
async function assertNotSold(
  { database, studentId }: LedgerContext,
  stageId: string,
): Promise<void> {
  try {
    await assertBooksNotSold(database, { studentId, stageIds: [stageId] });
  } catch (error) {
    throw error instanceof TRPCError ? badRequest(error.message) : error;
  }
}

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

async function freeSlot(
  { database }: LedgerContext,
  { slot, stageId }: Pick<SoldBook, "slot" | "stageId">,
): Promise<void> {
  if (!slot) return;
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
  await assertNotSold(context, stageId);
  const cents = charges.reduce((sum, row) => sum + row.cents, 0);
  const material = await materialOf(context, { book, cents });
  const slot = await claimSlot(context, { contractId: link.contractId, stageId });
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
  return { orderId, stageId, contractId: link.contractId, slot };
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

/** Redoing sells it again, unless it was sold another way in the meantime. */
export async function sellAgain(context: LedgerContext, books: SoldBook[]): Promise<SoldBook[]> {
  const { database, actor } = context;
  const sold: SoldBook[] = [];
  for (const book of books) {
    await assertNotSold(context, book.stageId);
    sold.push({ ...book, slot: await claimSlot(context, book) });
    await database.order.update({
      where: { id: book.orderId },
      data: { deletedAt: null, updatedById: actor.id },
    });
  }
  return sold;
}
