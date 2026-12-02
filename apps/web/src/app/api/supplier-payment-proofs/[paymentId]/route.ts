import {
  type Context,
  createTRPCContext,
  downloadSupplierPaymentProof,
  receiveSupplierPaymentProof,
} from "@lazuli/api";
import { auth } from "@lazuli/auth/server";

export const runtime = "nodejs";

type Route = { params: Promise<{ paymentId: string }> };

async function context(request: Request): Promise<Context> {
  const session = await auth.getSession({ headers: request.headers });
  return createTRPCContext({ session, headers: request.headers });
}

export async function POST(request: Request, { params }: Route): Promise<Response> {
  const { paymentId } = await params;
  return receiveSupplierPaymentProof(await context(request), { paymentId, request });
}

export async function GET(request: Request, { params }: Route): Promise<Response> {
  const { paymentId } = await params;
  return downloadSupplierPaymentProof(await context(request), paymentId);
}
