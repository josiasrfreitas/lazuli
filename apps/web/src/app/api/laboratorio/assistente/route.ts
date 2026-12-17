import { loadAssistantLab } from "~/features/assistant/recorded/config";
import { createTRPCContext } from "@lazuli/api";
import { auth } from "@lazuli/auth/server";

const notFound = 404,
  forbidden = 403,
  unsupportedType = 415;
export async function POST(request: Request): Promise<Response> {
  if (!loadAssistantLab) return new Response(null, { status: notFound });
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: unsupportedType });
  const session = await auth.getSession({ headers: request.headers });
  const context = await createTRPCContext({ session, headers: request.headers });
  if (context.staffUser?.role !== "SYSTEM_ADMIN") return new Response(null, { status: forbidden });
  const { labResponse } = await import("@lazuli/api/assistant-lab");
  try {
    return await labResponse(context, request);
  } catch {
    return new Response(null, { status: forbidden });
  }
}
