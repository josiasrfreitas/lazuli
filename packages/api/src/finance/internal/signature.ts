import type { TransactionClient } from "@lazuli/db";
import { TRPCError } from "@trpc/server";
const DATE_LENGTH = 10;
type Signature = {
  version: number;
  state: "signed" | "unknown";
  date: string | null;
  recordedBy: { id: string; name: string } | null;
  reason: string | null;
};
export const signatureSelect = {
  signedOn: true,
  signatureVersion: true,
  signatureRecordedBy: { select: { id: true, name: true } },
} as const;

export function contractSignature(row: {
  signedOn: Date | null;
  signatureVersion: number;
  signatureRecordedBy: { id: string; name: string } | null;
}): Signature {
  return {
    version: row.signatureVersion,
    state: row.signedOn ? ("signed" as const) : ("unknown" as const),
    date: row.signedOn?.toISOString().slice(0, DATE_LENGTH) ?? null,
    recordedBy: row.signatureRecordedBy,
    reason: row.signedOn ? null : "Assinatura sem informação",
  };
}

export async function saveSignature(
  db: TransactionClient,
  {
    contractId,
    signedOn,
    version,
    actorId,
  }: { contractId: string; signedOn: string | null; version: number; actorId: string },
): Promise<Signature> {
  const result = await db.contract.updateMany({
    where: {
      id: contractId,
      deletedAt: null,
      signatureVersion: version,
      signedOn: signedOn ? null : { not: null },
    },
    data: {
      signedOn: signedOn ? new Date(signedOn) : null,
      signatureRecordedById: signedOn ? actorId : null,
      signatureVersion: { increment: 1 },
    },
  });
  if (!result.count)
    throw new TRPCError({
      code: "CONFLICT",
      message: "Confira o registro de assinatura e atualize o contrato.",
    });
  return contractSignature(
    await db.contract.findUniqueOrThrow({
      where: { id: contractId },
      select: signatureSelect,
    }),
  );
}
