import { allowedSubjects } from "@lazuli/domain";
import type { Prisma } from "@lazuli/db";
import type { StaffUser } from "../trpc/context.js";
export function visibleNotes(actor: StaffUser): Prisma.NoteWhereInput {
  return {
    deletedAt: null,
    subject: { in: allowedSubjects(actor.role) },
    OR: [
      { student: { deletedAt: null } },
      { class: { deletedAt: null } },
      { plan: { deletedAt: null } },
    ],
  };
}
