import type { FinanceRemovePlannedBookInput } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import type { FinanceDatabase } from "./shared.js";

const LIVE_SALE_MESSAGE =
  "Este livro tem cobrança no contrato. Cancele o material antes de remover o livro combinado.";

export type RemovedPlannedBook = {
  contractId: string;
  semester: number;
  stageId: string | null;
  stageName: string | null;
};

/**
 * Removes a book the contract promised but never charged. A live material sale of the same stage
 * (not cancelled, not deleted) keeps the slot: that sale is cancelled first.
 */
export async function removePlannedBook(
  database: FinanceDatabase,
  values: FinanceRemovePlannedBookInput,
): Promise<RemovedPlannedBook> {
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${values.commandId}, 0))`;
  await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${values.contractId}::uuid FOR UPDATE`;
  const book = await database.contractBook.findUnique({
    where: { contractId_semester: { contractId: values.contractId, semester: values.semester } },
    select: { stageId: true, stage: { select: { name: true } } },
  });
  if (!book) throw notFound("Livro combinado não encontrado neste contrato.");
  if (book.stageId) {
    const sale = await database.order.findFirst({
      where: {
        contractId: values.contractId,
        kind: "MATERIAL",
        deletedAt: null,
        cancelledAt: null,
        material: {
          OR: [{ stageId: book.stageId }, { items: { some: { stageId: book.stageId } } }],
        },
      },
      select: { id: true },
    });
    if (sale) throw badRequest(LIVE_SALE_MESSAGE);
  }
  await database.contractBook.delete({
    where: { contractId_semester: { contractId: values.contractId, semester: values.semester } },
  });
  return {
    contractId: values.contractId,
    semester: values.semester,
    stageId: book.stageId,
    stageName: book.stage?.name ?? null,
  };
}
