import type { Prisma } from "@lazuli/db";
import { purchasedBooks, studentMaterialSaleWhere } from "@lazuli/db/material-purchases";
import { priceAfterDiscountCents, saoPauloDateOnly } from "@lazuli/domain";
import {
  z,
  type ContractMaterialInput,
  type LedgerCharge,
  type LedgerEnrollment,
} from "@lazuli/validators";
import { badRequest, conflict } from "../../trpc/errors.js";
import {
  claimPlannedBooks,
  materialCatalogScope,
  materialCreateData,
} from "./contract-materials.js";
import { lockMaterialSales } from "./material-resale.js";
import { plannedTerms, withScheduleFees, type PlannedTerms } from "./material-schedule.js";
import { readMaterialPrice } from "./settings.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { chargeTitle, type Facts } from "./student-ledger-facts.js";
import { createLedgerOrder, linkForPayer, totalOf } from "./student-ledger-orders.js";
import { recordEnrollment } from "./student-ledger-registration.js";
import { dateBR, moneyBRL } from "./shared.js";

/** The line of the contract's list of books that a sale filled, to be emptied when it goes back. */
const slotSchema = z
  .object({
    contractId: z.string().uuid(),
    stageId: z.string().uuid(),
    semester: z.number().int(),
    created: z.boolean(),
  })
  .strict();
const soldBooksSchema = z.array(
  z
    .object({
      orderId: z.string().uuid(),
      stageIds: z.array(z.string().uuid()),
      contractId: z.string().uuid().nullable(),
      slots: z.array(slotSchema),
      /** The sales of the same books that stood when this one was confirmed. */
      soldBefore: z.array(z.string().uuid()),
    })
    .strict(),
);
export type SoldBook = z.infer<typeof soldBooksSchema>[number];
type Asked = LedgerContext["books"][number];
type Slot = SoldBook["slots"][number];
type Sale = { id: string; contractId: string | null; on: string; createdAt: Date };
/** One book of a sale, with the standing sales it already has. */
type Copy = { stageId: string; sales: Sale[] };

const FULL_PCT = 100;
const CHARGE_REPEATED =
  "A mesma parcela aparece em dois livros. Atualize a página e tente de novo.";
const BOOK_REPEATED = "O mesmo livro aparece duas vezes nesta venda. Deixe só um.";

export const readSoldBooks = (value: Prisma.JsonValue): SoldBook[] => soldBooksSchema.parse(value);

/** The student's standing sales of the book, newest first, held until the end. */
async function salesOf({ database, studentId }: LedgerContext, stageId: string): Promise<Sale[]> {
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
  return rows.map(({ order: { id, contractId, createdAt } }) => ({
    id,
    contractId,
    createdAt,
    on: saoPauloDateOnly(createdAt),
  }));
}

async function copiesOf(context: LedgerContext, stageIds: string[]): Promise<Copy[]> {
  const copies: Copy[] = [];
  for (const stageId of stageIds) copies.push({ stageId, sales: await salesOf(context, stageId) });
  return copies;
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
  { book, copies }: { book: Asked; copies: Copy[] },
): Promise<void> {
  const seen = new Set(book.soldBeforeIds);
  for (const { stageId, sales } of copies) {
    const [newest] = sales;
    if (!newest || seen.has(newest.id)) continue;
    const sold = await alreadySold(context, { stageId, on: newest.on });
    throw badRequest(`${sold} Para vender outro, confirme que é mais um.`);
  }
}

const booksRecorded = async ({ database, studentId }: LedgerContext): Promise<SoldBook[]> => {
  const changes = await database.studentLedgerChange.findMany({
    where: { studentId },
    select: { books: true },
  });
  return changes.flatMap(({ books }) => readSoldBooks(books));
};

const agreedMaterial = (
  stageIds: string[],
  input: Pick<ContractMaterialInput, "category" | "expectedTotalCents"> &
    Partial<ContractMaterialInput>,
): ContractMaterialInput => ({
  stageIds,
  payment: "CASH",
  installmentCount: 1,
  quoteVersion: "AGREED_PRICE",
  schedule: [],
  ...input,
});

/** Fills the contract's list of books as any sale does; the price typed here is the agreed one. */
async function claimSlot(
  { database }: LedgerContext,
  { contractId, stageId }: { contractId: string; stageId: string },
): Promise<Slot[]> {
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
      material: agreedMaterial([stageId], { category: "ADULT", expectedTotalCents: 0 }),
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
  if (!filled || known?.stageId === stageId) return [];
  return [{ contractId, stageId, semester: filled.semester, created: known === undefined }];
}

/**
 * A contract lists a book once, however many copies it sold. The other copies share the line of
 * the first, and it is emptied with the last of them.
 */
async function slotsFor(
  context: LedgerContext,
  { contractId, copies }: { contractId: string | null; copies: Copy[] },
): Promise<Slot[]> {
  if (!contractId) return [];
  const slots: Slot[] = [];
  for (const { stageId, sales } of copies) {
    const shared = new Set(
      sales.filter((sale) => sale.contractId === contractId).map(({ id }) => id),
    );
    if (shared.size === 0) {
      slots.push(...(await claimSlot(context, { contractId, stageId })));
      continue;
    }
    const recorded = await booksRecorded(context);
    const slot = recorded
      .filter(({ orderId }) => shared.has(orderId))
      .flatMap((row) => row.slots)
      .find((row) => row.stageId === stageId);
    if (slot) slots.push(slot);
  }
  return slots;
}

async function freeSlots(
  context: LedgerContext,
  { slots, orderId }: Pick<SoldBook, "slots" | "orderId">,
): Promise<void> {
  const { database } = context;
  for (const { contractId, semester, stageId, created } of slots) {
    const sales = await salesOf(context, stageId);
    if (sales.some((sale) => sale.id !== orderId && sale.contractId === contractId)) continue;
    const where = { contractId, semester, stageId };
    await (created
      ? database.contractBook.deleteMany({ where })
      : database.contractBook.updateMany({ where, data: { stageId: null } }));
  }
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

type PriceList = NonNullable<Awaited<ReturnType<typeof readMaterialPrice>>>;
type Stage = {
  id: string;
  name: string;
  internalCode: string;
  track: { ageGroup: string };
};

async function stagesOf(
  { database }: LedgerContext,
  stageIds: string[],
): Promise<[Stage, ...Stage[]]> {
  const rows = await database.stage.findMany({
    where: { ...materialCatalogScope, id: { in: stageIds } },
    select: {
      id: true,
      name: true,
      internalCode: true,
      track: { select: { ageGroup: true } },
    },
  });
  const [first, ...others] = stageIds.flatMap((id) => rows.filter((row) => row.id === id));
  if (!first || rows.length < stageIds.length)
    throw badRequest("Um dos livros não está mais no catálogo. Escolha outro.");
  return [first, ...others];
}

const bandOf = ({ track }: Stage): "child" | "adult" =>
  track.ageGroup === "CHILD" ? "child" : "adult";

/** The school's price of these books on the day; none when one of them has no price. */
function listPrice(stages: Stage[], prices: PriceList | null): number {
  const each = stages.map((stage) => prices?.[bandOf(stage)].cashCents ?? 0);
  return each.includes(0) ? 0 : each.reduce((sum, price) => sum + price, 0);
}

/** What the page says the books cost: agreed in the contract, or else the school's price. */
async function priceNow(
  { database }: LedgerContext,
  { stages, contractId, sold }: { stages: Stage[]; contractId: string | null; sold: string[] },
): Promise<number | null> {
  const prices = await readMaterialPrice(database);
  // What the contract agreed was the price of the copy it already sold, not of another one.
  const promised = stages.flatMap(({ id }) => (sold.includes(id) ? [] : [id]));
  const agreed = contractId
    ? await database.contractBook.findMany({
        where: { contractId, stageId: { in: promised } },
        select: { stageId: true, agreedPriceCents: true },
      })
    : [];
  const each = stages.map(
    (stage) =>
      agreed.find(({ stageId }) => stageId === stage.id)?.agreedPriceCents ??
      listPrice([stage], prices),
  );
  return each.includes(0) ? null : each.reduce((sum, cents) => sum + cents, 0);
}

/** Nobody sells by a price that changed after the page was opened. */
async function assertSeenPrice(
  context: LedgerContext,
  { book, contractId, copies }: { book: Asked; contractId: string | null; copies: Copy[] },
): Promise<void> {
  const stages = await stagesOf(context, book.stageIds);
  const sold = copies.flatMap(({ stageId, sales }) =>
    sales.some((sale) => sale.contractId === contractId) ? [stageId] : [],
  );
  const cents = await priceNow(context, { stages, contractId, sold });
  const seen = book.seenPriceCents;
  if (cents === seen) return;
  const names = stages.map(({ name }) => name).join(", ");
  const was = seen === null ? "não tinha preço" : `era ${moneyBRL(seen)}`;
  const is = cents === null ? "não tem preço" : `é ${moneyBRL(cents)}`;
  throw conflict(
    `O preço registrado de ${names} mudou: ${was} e agora ${is}. Nada foi salvo; confira o valor e salve de novo.`,
  );
}

const scholarshipOf = ({
  scholarshipPct,
  scholarshipAgreement,
}: Asked): Pick<ContractMaterialInput, "scholarshipPct" | "scholarshipAgreement"> =>
  scholarshipAgreement ? { scholarshipPct: scholarshipPct ?? FULL_PCT, scholarshipAgreement } : {};

/** What is left of the price has to be what the installments ask for. */
function assertScholarship(
  { scholarshipPct: pct }: Asked,
  { priceCents, cents }: { priceCents: number; cents: number },
): void {
  if (pct === undefined) return;
  const left = priceAfterDiscountCents(priceCents, pct);
  if (left !== cents)
    throw badRequest(
      `Com bolsa de ${pct.toLocaleString("pt-BR")}%, ${moneyBRL(priceCents)} ficam em ${moneyBRL(left)}, e as parcelas somam ${moneyBRL(cents)}. Acerte as parcelas ou a bolsa.`,
    );
}

/** How each installment is expected to come in. The contract prints them from here. */
async function planPayments(
  context: LedgerContext,
  input: { book: Asked; charges: LedgerCharge[]; prices: PriceList | null },
): Promise<PlannedTerms[]> {
  const { book, charges, prices } = input;
  const planned = new Map((book.planned ?? []).map((line) => [line.chargeId, line]));
  if ([...planned.keys()].some((id) => !book.chargeIds.includes(id)))
    throw badRequest("A forma prevista é de uma parcela que não está nesta venda.");
  const methods = await context.database.paymentMethod.findMany({
    where: { active: true, code: { in: [...planned.values()].map(({ method }) => method) } },
    select: { code: true, allowsExternalInstallments: true },
  });
  return charges.map(({ id, cents }) => {
    const line = planned.get(id);
    const terms = plannedTerms(
      {
        externalInstallments: line?.installments ?? 1,
        ...(line && { method: line.method }),
        ...(line?.feePct !== undefined && { cardFeePct: line.feePct }),
      },
      { amountCents: cents, methods, rates: prices?.cardFeeRates ?? {} },
    );
    context.planned.set(id, terms);
    return terms;
  });
}

async function materialOf(
  context: LedgerContext,
  { book, charges, cents }: { book: Asked; charges: LedgerCharge[]; cents: number },
): Promise<Prisma.MaterialOrderCreateWithoutOrderInput> {
  const stages = await stagesOf(context, book.stageIds);
  const prices = await readMaterialPrice(context.database);
  const listed = listPrice(stages, prices) || (book.priceCents ?? cents);
  const free = charges.length === 0;
  const priceCents = book.scholarshipPct === undefined ? cents : (book.priceCents ?? listed);
  assertScholarship(book, { priceCents, cents });
  const sale = materialCreateData({
    orderedStages: stages,
    material: agreedMaterial(book.stageIds, {
      category: bandOf(stages[0]) === "child" ? "CHILD" : "ADULT",
      expectedTotalCents: cents,
      ...(!free && priceCents !== listed && { priceOverrideCents: priceCents }),
      ...scholarshipOf(book),
    }),
    quote: { cashCents: listed, totalCents: listed },
    cash: true,
    cardFeePct: 0,
  });
  const installments = await planPayments(context, { book, charges, prices });
  if (!free) withScheduleFees(sale, { receivableCents: cents, installments });
  return sale;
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
  const { stageIds } = book;
  if (new Set(stageIds).size < stageIds.length) throw badRequest(BOOK_REPEATED);
  const charges = chargesOf(book, fresh);
  const cents = totalOf(charges);
  const enrollmentId = charges[0] ? charges[0].enrollmentId : (book.enrollmentId ?? null);
  const enrollment = enrollments.find(({ id }) => id === enrollmentId);
  const copies = await copiesOf(context, stageIds);
  await assertSeenPrice(context, { book, contractId: enrollment?.contractId ?? null, copies });
  if (enrollment) await recordEnrollment(context, enrollment);
  const link = await linkForPayer(context, { kind: "MATERIAL", enrollmentId });
  await assertConfirmed(context, { book, copies });
  const material = await materialOf(context, { book, charges, cents });
  const { contractId } = link;
  const slots = await slotsFor(context, { contractId, copies });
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
  const soldBefore = [...new Set(copies.flatMap(({ sales }) => sales.map(({ id }) => id)))];
  return { orderId, stageIds, contractId, slots, soldBefore };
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
  if (new Set(asked).size < asked.length) throw badRequest(CHARGE_REPEATED);
  for (const book of context.books)
    context.sold.push(
      await sellBook(context, { book, fresh, payerId, enrollments: wanted.enrollments }),
    );
}

/** Undoing takes the sale and its place in the contract; its charges leave with the others. */
export async function takeBackBooks(context: LedgerContext, books: SoldBook[]): Promise<void> {
  const { database, actor, now } = context;
  for (const book of books) await freeSlots(context, book);
  await database.order.updateMany({
    where: { id: { in: books.map(({ orderId }) => orderId) }, deletedAt: null },
    data: { deletedAt: now, updatedById: actor.id },
  });
}

/** Two copies were confirmed when one of them was sold with the other in sight. */
async function assertStillConfirmed(
  context: LedgerContext,
  { orderId, copies, act }: { orderId: string; copies: Copy[]; act: string },
): Promise<void> {
  if (copies.every(({ sales }) => sales.length === 0)) return;
  const recorded = await booksRecorded(context);
  const seen = new Set(
    recorded.flatMap((row) => {
      if (row.orderId === orderId) return row.soldBefore;
      return row.soldBefore.includes(orderId) ? [row.orderId] : [];
    }),
  );
  for (const { stageId, sales } of copies) {
    const unseen = sales.find(({ id }) => !seen.has(id));
    if (!unseen) continue;
    const sold = await alreadySold(context, { stageId, on: unseen.on });
    throw badRequest(
      `${sold} ${act} venderia outro sem ninguém confirmar. Se for mais um, use “Lançar cobrança”.`,
    );
  }
}

/** Redoing sells it again, unless it was sold another way in the meantime. */
export async function sellAgain(context: LedgerContext, books: SoldBook[]): Promise<SoldBook[]> {
  const { database, actor } = context;
  const sold: SoldBook[] = [];
  for (const book of books) {
    const { orderId, contractId } = book;
    const copies = await copiesOf(context, book.stageIds);
    await assertStillConfirmed(context, { orderId, copies, act: "Refazer" });
    sold.push({ ...book, slots: await slotsFor(context, { contractId, copies }) });
    await database.order.update({
      where: { id: orderId },
      data: { deletedAt: null, updatedById: actor.id },
    });
  }
  return sold;
}

/**
 * A sale called off that stands again, for whoever has not sold the same book since. The ones that
 * already stood next to it only come back to how they were.
 */
export async function assertStandsAgain(
  context: LedgerContext,
  { orderId, calledOffAt }: { orderId: string; calledOffAt: Date },
): Promise<void> {
  const material = await context.database.materialOrder.findUnique({
    where: { orderId },
    select: { stageId: true, items: { select: { stageId: true } } },
  });
  if (!material) return;
  const books = purchasedBooks(material.items, { stageId: material.stageId });
  const copies = await copiesOf(
    context,
    books.map(({ stageId }) => stageId),
  );
  await assertStillConfirmed(context, {
    orderId,
    copies: copies.map((copy) => ({
      ...copy,
      sales: copy.sales.filter(({ id, createdAt }) => id !== orderId && createdAt > calledOffAt),
    })),
    act: "Reativar esta venda",
  });
}
