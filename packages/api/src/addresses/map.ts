import { googleBrowserKey, googleMapsEnabled } from "@lazuli/integrations/address-search";
import { readSchoolMapAsset } from "@lazuli/integrations/school-map";
import { createServiceLogger, safeError } from "@lazuli/logging";
import type { Context } from "../trpc/context.js";
import { isAdministrator } from "../trpc/rbac.js";

const logger = createServiceLogger("web");
const BASE_PATH = "/api/school-map/";

export async function schoolMapResponse(context: Context, request: Request): Promise<Response> {
  if (!context.staffUser) return new Response(null, { status: 401 });
  if (!isAdministrator(context.staffUser)) return new Response(null, { status: 403 });
  const url = new URL(request.url);
  if (url.pathname === BASE_PATH + "config") {
    return Response.json(
      googleMapsEnabled()
        ? { provider: "google", browserKey: googleBrowserKey() }
        : { provider: "aws" },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (googleMapsEnabled()) return new Response(null, { status: 404 });
  try {
    const asset = await readSchoolMapAsset({
      path: url.pathname
        .slice(BASE_PATH.length)
        .split("/")
        .map((segment) => decodeURIComponent(segment)),
      dark: url.searchParams.get("theme") !== "light",
      baseUrl: BASE_PATH.slice(0, -1),
    });
    if (!asset) return new Response(null, { status: 404 });
    return new Response(Uint8Array.from(asset.body).buffer, {
      headers: {
        "Content-Type": asset.contentType,
        "Cache-Control": `private, ${asset.cacheControl.replaceAll(/\bpublic,?\s*/gu, "")}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    logger.error({ request_id: context.requestId, ...safeError(error) }, "School map unavailable");
    return Response.json(
      { message: "Não foi possível carregar o mapa. Tente novamente." },
      { status: 503 },
    );
  }
}
