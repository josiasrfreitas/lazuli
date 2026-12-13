import { TRPCError } from "@trpc/server";
import { finance } from "./index.js";
import { proofFileSchema, z } from "@lazuli/validators";
import type { Context } from "../trpc/context.js";
import { paymentProofStaff } from "./payment-proofs.js";
import {
  privateProofResponse,
  proofBytes,
  proofFailure,
  proofUploadInput,
} from "./payment-proof-transport.js";

function requirePaymentId(id: string): void {
  if (!z.string().uuid().safeParse(id).success)
    throw new TRPCError({ code: "NOT_FOUND", message: "Pagamento não encontrado." });
}

export async function receiveSupplierPaymentProof(
  ctx: Context,
  { paymentId, request }: { paymentId: string; request: Request },
): Promise<Response> {
  try {
    const staff = paymentProofStaff(ctx, "expenses");
    requirePaymentId(paymentId);
    const metadata = proofUploadInput(request, proofFileSchema);
    const bytes = await proofBytes(request, metadata);
    await finance(ctx.db, staff.id).attachSupplierProof({ paymentId, metadata, bytes });
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return proofFailure(error instanceof Error ? error : null);
  }
}

export async function downloadSupplierPaymentProof(
  ctx: Context,
  paymentId: string,
): Promise<Response> {
  try {
    const staff = paymentProofStaff(ctx, "expenses");
    requirePaymentId(paymentId);
    const proof = await finance(ctx.db, staff.id).supplierProof(paymentId);
    return await privateProofResponse(proof, "inline");
  } catch (error) {
    return proofFailure(error instanceof Error ? error : null);
  }
}
