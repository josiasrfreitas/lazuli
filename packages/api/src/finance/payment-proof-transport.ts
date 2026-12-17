import { proofUploadInput, proofBytes } from "../files/bytes.js";
export { proofUploadInput, proofBytes, requireSameOrigin } from "../files/bytes.js";
import { reportTransportError } from "../telemetry.js";
import { TRPCError } from "@trpc/server";
import { getStorage } from "@lazuli/storage";
import { paymentProofUploadSchema, z } from "@lazuli/validators";
import type { Context } from "../trpc/context.js";
import { paymentProofStaff, savePaymentProof } from "./payment-proofs.js";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };
const INTERNAL_ERROR_STATUS = 500;
export function proofFailure(error: Error | null): Response {
  reportTransportError(error, "payment-proof");
  const known = error instanceof TRPCError ? error : null;
  const statuses: Record<string, number> = {
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFLICT: 409,
    BAD_REQUEST: 400,
  };
  return Response.json(
    { message: known?.message ?? "Não foi possível acessar o comprovante. Tente novamente." },
    {
      status: known ? (statuses[known.code] ?? INTERNAL_ERROR_STATUS) : INTERNAL_ERROR_STATUS,
      headers: PRIVATE_HEADERS,
    },
  );
}

export async function receivePaymentProof(ctx: Context, request: Request): Promise<Response> {
  try {
    paymentProofStaff(ctx, "contracts-receivables");
    const input = proofUploadInput(request, paymentProofUploadSchema);
    const bytes = await proofBytes(request, input);
    return Response.json(await savePaymentProof(ctx, { input, bytes }), {
      headers: PRIVATE_HEADERS,
    });
  } catch (error) {
    return proofFailure(error instanceof Error ? error : null);
  }
}

export async function downloadPaymentProof(ctx: Context, id: string): Promise<Response> {
  try {
    paymentProofStaff(ctx, "contracts-receivables");
    if (!z.string().uuid().safeParse(id).success)
      throw new TRPCError({ code: "NOT_FOUND", message: "Comprovante não encontrado." });
    const row = await ctx.db.paymentProof.findFirst({
      where: { id, paymentEntry: { deletedAt: null } },
    });
    return await privateProofResponse(row);
  } catch (error) {
    return proofFailure(error instanceof Error ? error : null);
  }
}

export async function privateProofResponse(
  row: { bucket: string; key: string; contentType: string; fileName: string } | null,
  disposition: "inline" | "attachment" = "attachment",
): Promise<Response> {
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Comprovante não encontrado." });
  const file = await getStorage().read(row);
  return new Response(Buffer.from(file.bytes), {
    headers: {
      ...PRIVATE_HEADERS,
      ...(disposition === "inline" && { "Content-Security-Policy": "sandbox" }),
      "Content-Type": row.contentType,
      "Content-Length": String(file.bytes.length),
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${disposition}; filename="comprovante"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    },
  });
}
