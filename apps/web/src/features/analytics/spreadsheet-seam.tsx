import type { ReactElement } from "react";

import type { AnalyticsPeriod } from "./period";
import type { AnalyticsView } from "./views";

/*
 * SEAM: "Baixar planilha" for a view (issue #365).
 *
 * The server side, a request that passes `catalog.exportAccess`, crosses the worker boundary,
 * re-runs the item as the requester and writes the workbook with `buildChartWorkbook`, is in pull
 * request #374, not merged. When it lands, return the action here: it sends the view's item keys,
 * the inputs `readInput` builds and the view's blocks (never rows), and shows the action only when
 * `exportAccess` allows it. Until then no view offers the action.
 */
export function SpreadsheetActionSeam(_props: {
  view: AnalyticsView;
  period: AnalyticsPeriod;
}): ReactElement | null {
  return null;
}
