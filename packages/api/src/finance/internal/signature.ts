export const signatureSelect = {
  signedOn: true,
  signatureVersion: true,
  signatureRecordedBy: { select: { id: true, name: true } },
} as const;

export function contractSignature(row: {
  signedOn: Date | null;
  signatureVersion: number;
  signatureRecordedBy: { id: string; name: string } | null;
}) {
  return {
    version: row.signatureVersion,
    state: row.signedOn ? ("signed" as const) : ("unknown" as const),
    date: row.signedOn?.toISOString().slice(0, 10) ?? null,
    recordedBy: row.signatureRecordedBy,
    reason: row.signedOn ? null : "Assinatura sem informação",
  };
}
