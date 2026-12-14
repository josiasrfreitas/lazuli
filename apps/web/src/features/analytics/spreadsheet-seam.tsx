import type { ReactElement } from "react";
import {
  CatalogExportButton,
  type CatalogExportRequest,
} from "../../components/catalog-export-button";
import { allEmpty, resultOf, type ChartBlock } from "../catalog-blocks/spec";
import { readInput, type AnalyticsPeriod } from "./period";
import type { ViewResults } from "./use-view-results";
import type { AnalyticsView } from "./views";

type Card = { view: AnalyticsView; period: AnalyticsPeriod; today: string; data: ViewResults };

// One workbook runs one item. Multi-read views put the exported item first
// and name its scope on the button. Never export stale rows during a period change.
export function spreadsheetRequest({
  view,
  period,
  today,
  data,
}: Card): CatalogExportRequest | null {
  if (data.state !== "ready" || data.stale) return null;
  const reads = Object.entries(view.reads);
  if (reads.some(([id]) => resultOf(data.results, id).status !== "ok")) return null;
  const first = reads[0];
  if (!first || (reads.length > 1 && !view.exportLabel)) return null;
  const [id, read] = first;
  const result = resultOf(data.results, id);
  if (allEmpty({ [id]: result }, { [id]: read.keys ?? [] })) return null;
  const chart = view.blocks.find(
    (block): block is ChartBlock => block.type === "chart" && block.result === id,
  );
  return { key: read.key, input: readInput(read, { period, today }), ...workbook(view, chart) };
}

function workbook(
  view: AnalyticsView,
  chart: ChartBlock | undefined,
): Pick<CatalogExportRequest, "title" | "chart"> {
  return {
    title: chart?.title ?? view.title,
    chart: chart
      ? {
          category: chart.category,
          series: chart.series.map(({ column, mark, axis }) => ({
            column,
            kind: mark,
            ...(chart.layout === "stacked" && mark !== "line" ? { stack: axis ?? "left" } : {}),
          })),
        }
      : null,
  };
}

export function SpreadsheetActionSeam(props: Card): ReactElement | null {
  const request = spreadsheetRequest(props);
  return request ? (
    <CatalogExportButton request={request} header label={props.view.exportLabel} />
  ) : null;
}
