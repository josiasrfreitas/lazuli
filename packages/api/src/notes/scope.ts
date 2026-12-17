import { TRPCError } from "@trpc/server";
import { allowedSubjects } from "@lazuli/auth/capabilities";
import type { Prisma } from "@lazuli/db";
import type { StaffUser } from "../trpc/context.js";
export function visibleNotes(actor: StaffUser): Prisma.NoteWhereInput {
  return {
    deletedAt: null,
    subject: { in: (actor.client ?? "app") === "app" ? allowedSubjects(actor.role) : [] },
    OR: [
      { student: { deletedAt: null } },
      { class: { deletedAt: null } },
      { plan: { deletedAt: null } },
    ],
  };
}
export function conflict(): never {
  throw new TRPCError({
    code: "CONFLICT",
    message: "A nota mudou. Seu texto continua no editor. Confira a versão atual antes de salvar.",
  });
}
