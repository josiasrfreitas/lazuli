import { chatResponse, createTRPCContext } from "@lazuli/api";
import { auth } from "@lazuli/auth/server";

export const runtime = "nodejs";

/** Streams a chat answer. Authorization, the model call and the usage row live in `@lazuli/api`. */
export async function POST(request: Request): Promise<Response> {
  const context = await createTRPCContext({
    session: await auth.getSession({ headers: request.headers }),
    headers: request.headers,
  });
  return chatResponse(context, request);
}
