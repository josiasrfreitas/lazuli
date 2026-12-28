import { saoPauloDateOnly } from "@lazuli/domain";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { toPublicRow } from "../installments-groups.js";
import { readInstallmentReceipts } from "./installment-receipts.js";
import { ledgerQuery } from "./installments-query.js";
import type { FinanceDatabase } from "./shared.js";
import { loadNamesakes, namedStudent } from "../../students/namesakes.js";
import { readStudentMaterials } from "./student-materials.js";

type Materials = Awaited<ReturnType<typeof readStudentMaterials>>;

export type StudentBookGroup = {
  orderId: string;
  /** The contract the sale belongs to; null for a sale outside a contract or an old charge. */
  contractId: string | null;
  /** The books of one sale; null only in old charges that kept no book. */
  name: string | null;
  inUse: boolean;
  soldOn: string | null;
  /** Every installment, oldest first. Empty when a full scholarship left nothing to charge. */
  rows: FinanceInstallmentRow[];
};

export type StudentBooks = {
  groups: StudentBookGroup[];
  /** Promised in a contract before every book became a charge, and never sold since. */
  planned: Pick<
    Materials["plannedBooks"][number],
    "contractId" | "semester" | "stageId" | "name" | "acquisitionSemester" | "agreedPriceCents"
  >[];
  soldStageIds: string[];
  suggestedStageId: string | null;
};

/** The student's books with all their installments together, however long the charge list is. */
export async function readStudentBooks(
  database: FinanceDatabase,
  input: { studentId: string; now: Date },
): Promise<StudentBooks> {
  const materials = await readStudentMaterials(database, input);
  const rows = await bookRows(database, input);
  const groups = groupBooks(materials, rows);
  const orders = await database.order.findMany({
    where: { id: { in: groups.map((group) => group.orderId) } },
    select: { id: true, contractId: true },
  });
  const contractOf = new Map(orders.map((order) => [order.id, order.contractId]));
  return {
    groups: groups
      .map((group) => ({ ...group, contractId: contractOf.get(group.orderId) ?? null }))
      .toSorted(byUrgency),
    planned: materials.plannedBooks
      .filter((book) => !book.acquired && !book.awaitingPayment)
      .map(({ contractId, semester, stageId, name, acquisitionSemester, agreedPriceCents }) => ({
        contractId,
        semester,
        stageId,
        name,
        acquisitionSemester,
        agreedPriceCents,
      })),
    soldStageIds: materials.acquisitions.flatMap((sale) => sale.books.map((book) => book.stageId)),
    suggestedStageId: materials.suggestedStageId,
  };
}

async function bookRows(
  database: FinanceDatabase,
  { studentId, now }: { studentId: string; now: Date },
): Promise<FinanceInstallmentRow[]> {
  const rows = await ledgerQuery({
    kysely: database.$kysely,
    businessDate: saoPauloDateOnly(now),
    studentId,
    search: undefined,
  })
    .selectFrom("ledger")
    .selectAll()
    .where("origin", "=", "MATERIAL")
    .orderBy("orderId")
    .orderBy("sequenceNumber")
    .execute();
  const receipts = await readInstallmentReceipts(
    database,
    rows.filter((row) => row.status === "PAID").map((row) => row.installmentId),
  );
  const { fullName } = await database.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { fullName: true },
  });
  const namesakes = await loadNamesakes(database, { studentIds: [studentId], now });
  const beneficiaries = {
    byOrder: new Map(
      rows.map((row) => [row.orderId, [namedStudent({ studentId, fullName }, namesakes)]]),
    ),
    ordered: [],
  };
  return rows.map((row) => ({
    ...toPublicRow(row, beneficiaries),
    ...receipts.get(row.installmentId),
  }));
}

function groupBooks(materials: Materials, rows: FinanceInstallmentRow[]): StudentBookGroup[] {
  const inUse = new Set(materials.current.map((book) => book.id));
  const groups = new Map<string, StudentBookGroup>(
    materials.acquisitions.map((sale) => [
      sale.id,
      {
        orderId: sale.id,
        contractId: null,
        name: sale.books.map((book) => book.name).join(" + "),
        inUse: sale.books.some((book) => inUse.has(book.stageId)),
        soldOn: sale.acquiredOn,
        rows: [],
      },
    ]),
  );
  for (const row of rows) {
    const group = groups.get(row.orderId) ?? {
      orderId: row.orderId,
      contractId: null,
      name: row.material?.name ?? null,
      inUse: false,
      soldOn: null,
      rows: [],
    };
    group.rows.push(row);
    groups.set(row.orderId, group);
  }
  return [...groups.values()];
}

/** What is still owed first, by due date; then the book in use; then the latest sales. */
function byUrgency(left: StudentBookGroup, right: StudentBookGroup): number {
  const [leftDue, rightDue] = [nextDue(left), nextDue(right)];
  if (leftDue !== rightDue) {
    if (!leftDue) return 1;
    return rightDue ? leftDue.localeCompare(rightDue) : -1;
  }
  return (
    Number(right.inUse) - Number(left.inUse) ||
    (right.soldOn ?? "").localeCompare(left.soldOn ?? "") ||
    left.orderId.localeCompare(right.orderId)
  );
}

function nextDue({ rows }: StudentBookGroup): string | undefined {
  return rows
    .filter((row) => row.collectibleBalanceCents > 0)
    .map((row) => row.dueDate)
    .toSorted((left, right) => left.localeCompare(right))[0];
}
