import type { StaffRole } from "@lazuli/auth/roles";
import { analyticsCardsFor, type AnalyticsCardMeta } from "../../analytics/card-catalog";
import { ANALYTICS_MODULES } from "../../analytics/modules";

/** Use the previewed role in the lab and the signed-in role in production. */
export function listingFor(role: StaffRole): AnalyticsCardMeta[] {
  return ANALYTICS_MODULES.flatMap((module) => analyticsCardsFor(role, module));
}
