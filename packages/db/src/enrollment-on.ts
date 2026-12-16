import type { Prisma } from "./generated/prisma/client.js";

/** Pass a date-only value. A scheduled pause or exit frees the seat on its effective day. */
export function enrolledOn(day: Date): Prisma.EnrollmentWhereInput {
  return {
    deletedAt: null,
    entryDate: { lte: day },
    OR: [{ exitDate: null }, { exitDate: { gt: day } }],
    actions: {
      none: { status: "SCHEDULED", kind: { in: ["PAUSE", "EXIT"] }, effectiveDate: { lte: day } },
    },
  };
}
