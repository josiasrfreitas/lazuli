import {
  createTRPCContext,
  downloadContractPreviewDocx,
  downloadContractPreviewPdf,
} from "@lazuli/api";
import { auth } from "@lazuli/auth/server";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await createTRPCContext({
    session: await auth.getSession({ headers: request.headers }),
    headers: request.headers,
  });
  const { id } = await params;
  const format = new URL(request.url).searchParams.get("format") ?? "pdf";
  if (format === "docx") return downloadContractPreviewDocx(ctx, id);
  if (format === "pdf") return downloadContractPreviewPdf(ctx, id);
  return new Response(null, { status: 404 });
}
