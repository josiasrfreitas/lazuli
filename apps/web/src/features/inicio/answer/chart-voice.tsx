"use client";

import type { ReactPortal } from "react";
import { createPortal } from "react-dom";
import { useActiveTooltipDataPoints, useIsTooltipActive } from "recharts";

import type { Row } from "../../catalog-blocks/spec";

/**
 * Says the point being read, from inside the chart to a live region outside it. The region is
 * always on the page, so the first point is announced too; the note that follows the pointer is
 * hidden from screen readers, so each point is said once.
 */
export function ChartVoice({
  region,
  say,
}: {
  region: HTMLElement | null;
  say: (row: Row) => string;
}): ReactPortal | null {
  const active = useIsTooltipActive();
  const point = useActiveTooltipDataPoints<Row>()?.[0];
  return region ? createPortal(active && point ? say(point) : "", region) : null;
}
