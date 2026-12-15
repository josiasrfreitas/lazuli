import type { AnalyticsCardMeta } from "~/features/analytics/card-catalog";

type CardMeta = Pick<AnalyticsCardMeta, "id" | "title" | "description">;

/**
 * Names a card of the record for the Analytics frame. The frame only derives the heading id from
 * it; these cards are not in the Analytics catalog and cannot be pinned.
 */
export function recordCard(id: string, text: { title: string; description: string }): CardMeta {
  return { id: `student.${id}` as never, ...text };
}
