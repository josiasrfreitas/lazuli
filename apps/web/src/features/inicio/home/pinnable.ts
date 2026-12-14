import type { StaffRole } from "@lazuli/auth/roles";

import type { AnalyticsCardMeta } from "../../analytics/card-catalog";
import { MODULE_LABEL } from "../../analytics/modules";

import { listingFor } from "./listing";

export type PinPeriod = { semester: string | null; year: number };
export type PinnableView = AnalyticsCardMeta & { moduleLabel: string; caption: string };

/** Production and profile previews share Analytics' capability gates and card sizes. */
export function offeredPinnable(role: StaffRole): PinnableView[] {
  return listingFor(role).map((card) => ({
    ...card,
    moduleLabel: MODULE_LABEL[card.module],
    caption: card.description,
  }));
}
