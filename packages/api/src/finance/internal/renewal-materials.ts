import { readMaterialCoverage, soldStages } from "@lazuli/db/material-purchases";
import { saoPauloDateOnly } from "@lazuli/domain";
import { activeEnrollments } from "./material-needs.js";
import { enrollmentForecast } from "./student-materials.js";
import type { Prisma } from "@lazuli/db";
import type { FinanceDatabase } from "./shared.js";
import { contractMaterialOptions } from "./contract-materials.js";

type MaterialTerms = Prisma.MaterialOrderGetPayload<Prisma.MaterialOrderDefaultArgs>;
type RenewalMaterials = {
  stageIds: string[];
  /** Books the previous contract only planned; the renewal offers each one as a charge to review. */
  carriedBooks: { stageId: string; agreedPriceCents: number | null }[];
  /** Only for tabs opened before `carriedBooks` existed; remove it in the next deploy. */
  acquisitionSemesters: (number | null)[];
  missingCount: number;
  category: MaterialTerms["category"];
  payment: MaterialTerms["payment"];
  installmentCount: number;
  scholarshipPct: number;
  scholarshipAgreement: string | null;
  priceOverrideCents: number | null;
  cardFeePct: number | null;
};
type Stage = { id: string; trackId: string; sequence: number };

export async function renewalMaterials(
  database: FinanceDatabase,
  { contractId, studentId, now }: { contractId: string; studentId: string; now: Date },
): Promise<RenewalMaterials | null> {
  const asOf = saoPauloDateOnly(now);
  const [sales, catalog, planned, coverage, enrollments] = await Promise.all([
    database.materialOrder.findMany({
      where: { order: { contractId, deletedAt: null, cancelledAt: null } },
      include: {
        stage: { select: { id: true, trackId: true, sequence: true } },
        items: { include: { stage: { select: { id: true, trackId: true, sequence: true } } } },
      },
      orderBy: [{ order: { createdAt: "desc" } }, { orderId: "asc" }],
    }),
    contractMaterialOptions(database),
    database.contractBook.findMany({
      where: { contractId },
      orderBy: { semester: "asc" },
      include: { stage: { select: { id: true, trackId: true, sequence: true } } },
    }),
    readMaterialCoverage(database, [studentId]),
    activeEnrollments(database, { studentId, today: new Date(asOf) }),
  ]);
  // A book with a receivable, paid or not, is never offered again: that would charge it twice.
  const acquired = soldStages(coverage.get(studentId));
  const academic = enrollmentForecast({ enrollments, acquired, catalog, asOf });
  if (academic.length === 0 && sales.length === 0 && planned.length === 0) return null;
  const books = new Map(
    sales.flatMap((sale) =>
      (sale.items.length > 0 ? sale.items.map((item) => item.stage) : [sale.stage]).map(
        (stage) => [stage.id, stage] as const,
      ),
    ),
  );
  for (const slot of planned) if (slot.stage) books.set(slot.stage.id, slot.stage);
  const carriedBooks = planned.flatMap((slot) =>
    slot.stage && !acquired.has(slot.stage.id)
      ? [{ stageId: slot.stage.id, agreedPriceCents: slot.agreedPriceCents }]
      : [],
  );
  const carried = carriedBooks.map((book) => book.stageId);
  const stageIds =
    enrollments.length > 0
      ? [...new Set([...carried, ...academic])]
      : suggestedStages(books.values(), {
          catalog,
          carried,
          minimumSlots: planned.length,
        }).filter((id) => !acquired.has(id));
  return {
    stageIds,
    carriedBooks,
    acquisitionSemesters: planned.map((slot) => slot.acquisitionSemester),
    missingCount: stageIds.filter((id) => !id).length,
    ...renewalTerms(sales[0]),
  };
}

/** Carried books keep their slot; the other slots move on to the next books of each track. */
function suggestedStages(
  books: Iterable<Stage>,
  { catalog, carried, minimumSlots }: { catalog: Stage[]; carried: string[]; minimumSlots: number },
): string[] {
  const tracks = new Map<string, { count: number; last: number }>();
  for (const book of books) {
    const track = tracks.get(book.trackId) ?? { count: 0, last: -1 };
    tracks.set(book.trackId, {
      count: track.count + (carried.includes(book.id) ? 0 : 1),
      last: Math.max(track.last, book.sequence),
    });
  }
  const stageIds = [...carried];
  for (const [trackId, track] of tracks) {
    for (let offset = 1; offset <= track.count; offset++) {
      stageIds.push(
        catalog.find((stage) => stage.trackId === trackId && stage.sequence === track.last + offset)
          ?.id ?? "",
      );
    }
  }
  while (stageIds.length < minimumSlots) stageIds.push("");
  return stageIds;
}

function renewalTerms(
  terms: MaterialTerms | undefined,
): Omit<RenewalMaterials, "stageIds" | "carriedBooks" | "acquisitionSemesters" | "missingCount"> {
  if (!terms) {
    return {
      category: "ADULT",
      payment: "CASH",
      installmentCount: 1,
      scholarshipPct: 0,
      scholarshipAgreement: null,
      priceOverrideCents: null,
      cardFeePct: null,
    };
  }
  return {
    category: terms.category,
    payment: terms.payment,
    installmentCount: terms.quotedInstallments,
    scholarshipPct: Number(terms.scholarshipPct),
    scholarshipAgreement: terms.scholarshipAgreement,
    priceOverrideCents: terms.priceOverrideCents,
    cardFeePct: terms.cardFeePct === null ? null : Number(terms.cardFeePct),
  };
}
