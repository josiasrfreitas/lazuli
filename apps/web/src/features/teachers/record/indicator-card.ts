import type { ComponentProps } from "react";
import type { CardFrame } from "~/features/analytics/card-frame";
import type { IndicatorId } from "./indicators";

type Card = ComponentProps<typeof CardFrame>["card"];

/** The shared frame, outside the catalog of the analytics page; the id only names the heading. */
export function teacherCard(
  id: IndicatorId | "waiting",
  { title, description }: { title: string; description: string },
): Card {
  return { id: `teacher.${id}` as never, title, description };
}
export const incidentsHeading = "cartao-teacher-occurrences";
