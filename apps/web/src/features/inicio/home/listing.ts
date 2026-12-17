import type { StaffRole } from "@lazuli/auth/roles";
import { analyticsCardsFor, type AnalyticsCardMeta } from "../../analytics/card-catalog";
import { ANALYTICS_MODULES } from "../../analytics/modules";

/** Every analysis a role may open. */
export function listingFor(role: StaffRole): AnalyticsCardMeta[] {
  return ANALYTICS_MODULES.flatMap((module) => analyticsCardsFor(role, module));
}
