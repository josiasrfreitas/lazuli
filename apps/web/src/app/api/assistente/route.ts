import { createTRPCContext } from "@lazuli/api";
import { assistantResponse } from "@lazuli/api/assistant";
import { auth } from "@lazuli/auth/server";

const forbidden = 403,
  unsupportedType = 415;
export async function POST(request: Request): Promise<Response> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return new Response(null, { status: unsupportedType });
  const session = await auth.getSession({ headers: request.headers });
  const context = await createTRPCContext({ session, headers: request.headers });
  return assistantResponse(context, request);
}
