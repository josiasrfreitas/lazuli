import { readMaterialCoverage, soldStages } from "@lazuli/db/material-purchases";
import { TRPCError } from "@trpc/server";
import type { FinanceDatabase } from "./shared.js";

export async function lockMaterialSales(
  database: FinanceDatabase,
  studentId: string,
): Promise<void> {
  await database.$queryRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${`material-sale:${studentId}`}, 0)) IS NULL AS locked
  `;
}

/**
 * A book is sold once per student. Suggestions and pickers already hide sold stages, but a
 * renewal opened before another sale, or a manual reselection, would still reach the server,
 * so every new material receivable is checked here, inside the saving transaction.
 *
 * Sales of one student are serialized by an advisory lock, so two concurrent saves cannot both
 * see the stage as unsold. Only the student's finance page sells another copy, once confirmed. A cancelled sale frees its book again; a forgiven one does not.
 */
export async function assertBooksNotSold(
  database: FinanceDatabase,
  { studentId, stageIds }: { studentId: string; stageIds: string[] },
): Promise<void> {
  if (stageIds.length === 0) return;
  if (new Set(stageIds).size !== stageIds.length)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "O mesmo livro aparece mais de uma vez nesta venda.",
    });
  await lockMaterialSales(database, studentId);
  const coverage = await readMaterialCoverage(database, [studentId]);
  const sold = soldStages(coverage.get(studentId));
  const repeated = stageIds.filter((stageId) => sold.has(stageId));
  if (repeated.length === 0) return;
  const stages = await database.stage.findMany({
    where: { id: { in: repeated } },
    select: { name: true, internalCode: true },
    orderBy: { internalCode: "asc" },
  });
  const names = stages.map((stage) => `${stage.name} · ${stage.internalCode}`);
  throw new TRPCError({
    code: "CONFLICT",
    message:
      names.length === 1
        ? `O livro ${names[0]} já foi vendido para este aluno. Para cobrá-lo de novo, cancele antes a venda anterior.`
        : `Os livros ${names.join(", ")} já foram vendidos para este aluno. Para cobrá-los de novo, cancele antes as vendas anteriores.`,
  });
}
