import type { Prisma } from "./generated/prisma/client.js";

/** Older imported memberships have no entry action. Scheduled and revoked entries are not history. */
export function effectiveEnrollmentHistory(today: Date): Prisma.EnrollmentWhereInput {
  const entry = {
    kind: { in: ["ENTRY", "RETURN"] },
    deletedAt: null,
  } satisfies Prisma.EnrollmentActionWhereInput;
  return {
    deletedAt: null,
    entryDate: { lte: today },
    OR: [{ actions: { none: entry } }, { actions: { some: { ...entry, status: "APPLIED" } } }],
  };
}
