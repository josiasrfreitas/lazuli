import { TRPCError } from "@trpc/server";
import type { Prisma } from "@lazuli/db";
import type { AssessmentBatchSave } from "@lazuli/validators";
import type { StaffUser } from "../trpc/context.js";
import type { AssessmentView } from "./read.js";
import { saveAssessment } from "./write.js";

export type BatchSaveResult =
  | {
      progressId: string;
      ok: true;
      version: number;
      status: AssessmentView["status"];
    }
  | { progressId: string; ok: false; message: string };

/**
 * Saves a class-wide entry student by student. Each student runs the single-save path in its
 * own transaction, so every rule (version, date window, unit order, recovery, assignment dates,
 * correction reason) applies unchanged and one refusal never discards a classmate's grade.
 * Business refusals come back per student; unexpected failures still abort the request.
 */
export async function saveAssessmentBatch(
  context: {
    transaction: <T>(work: (database: Prisma.TransactionClient) => Promise<T>) => Promise<T>;
    staffUser: StaffUser;
    now: Date;
  },
  input: AssessmentBatchSave,
): Promise<BatchSaveResult[]> {
  const results: BatchSaveResult[] = [];
  for (const entry of input.entries) {
    try {
      const saved = await context.transaction((database) =>
        saveAssessment({ database, staffUser: context.staffUser, now: context.now }, entry),
      );
      results.push({
        progressId: entry.progressId,
        ok: true,
        version: saved.version,
        status: saved.status,
      });
    } catch (error) {
      if (!(error instanceof TRPCError) || error.code === "INTERNAL_SERVER_ERROR") throw error;
      results.push({ progressId: entry.progressId, ok: false, message: error.message });
    }
  }
  return results;
}
