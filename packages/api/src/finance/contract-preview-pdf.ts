import { TRPCError } from "@trpc/server";
import { Prisma } from "@lazuli/db/prisma";
import {
  contractPreviewFingerprint,
  contractPreviewPerson,
  missingStudentContractFields,
  saoPauloDateOnly,
  supplementContractPerson,
  type StudentContractPreviewInput,
} from "@lazuli/domain";
import {
  dispatchContractPreviewDocx,
  dispatchContractPreviewPdf,
} from "@lazuli/integrations/hatchet";
import {
  contractPreviewSnapshotSchema,
  getArtifactInputSchema,
  requestContractPreviewPdfSchema,
  type z,
} from "@lazuli/validators";
import { downloadExport, exportStatus } from "../private-export.js";
import { readStudentProfile } from "../students/data.js";
import type { StudentProfile } from "../students/profile.js";
import type { Context } from "../trpc/context.js";
import { badRequest } from "../trpc/errors.js";
import { adminProcedure, capabilityProcedure } from "../trpc/init.js";
import { readContractDraftTerms } from "./internal/student-summary.js";

const MILLISECONDS_PER_MINUTE = 60_000;
const PREVIEW_LIFETIME_MINUTES = 30;
const PREVIEW_LIFETIME_MS = PREVIEW_LIFETIME_MINUTES * MILLISECONDS_PER_MINUTE;
type PreviewRequest = z.infer<typeof requestContractPreviewPdfSchema>;
type Snapshot = z.infer<typeof contractPreviewSnapshotSchema>;

function contractSigner(
  input: PreviewRequest,
  {
    profile,
    student,
  }: {
    profile: Pick<StudentProfile, "guardian">;
    student: ReturnType<typeof supplementContractPerson>;
  },
): ReturnType<typeof contractPreviewPerson> {
  if (input.signer === "student") return student;
  // "Outra pessoa" starts empty: only the values typed for this document are printed.
  if (input.signer === "other") return contractPreviewPerson(null, null);
  const guardian = profile.guardian;
  if (!guardian) throw badRequest("Confira o responsável do aluno.");
  return contractPreviewPerson(guardian, guardian.address ?? null);
}

export async function contractPreviewSnapshot(
  input: PreviewRequest,
  {
    profile,
    terms,
    today,
  }: {
    profile: Pick<StudentProfile, "contact" | "guardian" | "address">;
    terms: Awaited<ReturnType<typeof readContractDraftTerms>>;
    today: string;
  },
): Promise<Snapshot> {
  const source = contractPreviewPerson(profile.contact, profile.address);
  const student = supplementContractPerson(source, { values: input.studentValues, today });
  const signer = contractSigner(input, { profile, student });
  const contractingParty = supplementContractPerson(signer, { values: input.partyValues, today });
  const draft: StudentContractPreviewInput = {
    ...terms,
    student,
    contractingParty,
    enrollmentFeeCents: terms.enrollmentFeeCents ?? (input.waived ? 0 : null),
    materialOffers: [],
    contractualObservations: input.observations,
    imageClause: input.includeImageClause ? "included" : "omitted",
    issuedOn: today,
  };
  const missing = missingStudentContractFields(draft);
  if (missing.length > 0)
    throw badRequest(`Complete os dados do contrato antes de baixar: ${missing.join("; ")}.`);
  if ((await contractPreviewFingerprint(draft)) !== input.previewFingerprint) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Os dados mudaram. Atualize a ficha e confira a prévia novamente.",
    });
  }
  // Only the printable fields belong in the temporary worker snapshot.
  delete draft.financialRules;
  const snapshot = contractPreviewSnapshotSchema.safeParse(draft);
  if (!snapshot.success) throw badRequest("Revise os dados do contrato antes de baixar o arquivo.");
  return snapshot.data;
}

const requestPreview = capabilityProcedure("contracts-receivables").input(
  requestContractPreviewPdfSchema,
);
export const requestContractPreviewPdf = requestPreview.mutation(({ ctx, input }) =>
  generatePreview(ctx, { input, format: "pdf" }),
);
export const requestContractPreviewDocx = requestPreview.mutation(({ ctx, input }) =>
  generatePreview(ctx, { input, format: "docx" }),
);

async function generatePreview(
  ctx: Context & { staffUser: NonNullable<Context["staffUser"]> },
  { input, format }: { input: PreviewRequest; format: "pdf" | "docx" },
): Promise<{ id: string }> {
  const now = ctx.now ?? new Date();
  const artifact = await ctx.db.$transaction(
    async (database) => {
      const terms = await readContractDraftTerms(database, {
        studentId: input.studentId,
        contractId: input.contractId,
        now,
      });
      const profile = await readStudentProfile({
        database,
        finance: true,
        id: input.studentId,
        now,
      });
      const snapshot = await contractPreviewSnapshot(input, {
        terms,
        profile,
        today: saoPauloDateOnly(now),
      });
      return database.generatedArtifact.create({
        data: {
          kind: format === "pdf" ? "CONTRACT_PREVIEW_PDF" : "CONTRACT_PREVIEW_DOCX",
          requestedById: ctx.staffUser.id,
          studentId: input.studentId,
          exportRequest: snapshot,
          expiresAt: new Date(now.getTime() + PREVIEW_LIFETIME_MS),
          fileName: `Lazuli - Contrato.${format}`,
        },
        select: { id: true },
      });
    },
    { isolationLevel: "RepeatableRead" },
  );
  try {
    const dispatch = format === "pdf" ? dispatchContractPreviewPdf : dispatchContractPreviewDocx;
    await dispatch(artifact.id);
  } catch {
    await ctx.db.generatedArtifact.updateMany({
      where: { id: artifact.id, startedAt: null },
      data: { failedAt: new Date(), errorCode: "DISPATCH_FAILED", exportRequest: Prisma.DbNull },
    });
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Não foi possível iniciar a geração do contrato.",
    });
  }
  return artifact;
}

export const contractPreviewPdfStatus = adminProcedure
  .input(getArtifactInputSchema)
  .query(({ ctx, input }) => exportStatus(ctx, { id: input.id, kind: "CONTRACT_PREVIEW_PDF" }));

export function downloadContractPreviewPdf(ctx: Context, id: string): Promise<Response> {
  return downloadExport(ctx, { id, kind: "CONTRACT_PREVIEW_PDF" });
}

export const contractPreviewDocxStatus = adminProcedure
  .input(getArtifactInputSchema)
  .query(({ ctx, input }) => exportStatus(ctx, { id: input.id, kind: "CONTRACT_PREVIEW_DOCX" }));

export function downloadContractPreviewDocx(ctx: Context, id: string): Promise<Response> {
  return downloadExport(ctx, { id, kind: "CONTRACT_PREVIEW_DOCX" });
}
