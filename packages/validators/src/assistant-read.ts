import { z } from "zod";

/** Rows of one page of a table, chosen to fit on the screen with its heading and pager. */
export const ASSISTANT_PAGE_SIZE = 15;
/**
 * The largest page. An answer may open a table with fewer rows than a page, and screens opened
 * before the page shrank still ask for this many.
 */
export const ASSISTANT_LARGEST_PAGE = 25;
/** Points of one series of a chart. */
export const ASSISTANT_CHART_POINTS = 120;
/** Cells of a heatmap. */
export const ASSISTANT_HEATMAP_CELLS = 576;
/** Every row a result may hold, for what can only be drawn from all of them. */
export const ASSISTANT_EVERY_ROW = 5000;
/** How far one can page into a result. */
export const ASSISTANT_REACHABLE_ROWS = 1000;
export const ASSISTANT_TABLE_COLUMNS = 8;

/** One window of a result, as the screen asks for it and the server accepts it. */
export const assistantReadSchema = z.object({
  type: z.literal("read"),
  conversation: z.string().uuid(),
  result: z.string().regex(/^r[1-9]\d*$/),
  columns: z.array(z.string()).min(1).max(ASSISTANT_TABLE_COLUMNS),
  offset: z.number().int().nonnegative().lt(ASSISTANT_REACHABLE_ROWS),
  limit: z.union([
    z.number().int().min(1).max(ASSISTANT_LARGEST_PAGE),
    z.literal(ASSISTANT_CHART_POINTS),
    z.literal(ASSISTANT_HEATMAP_CELLS),
    z.literal(ASSISTANT_EVERY_ROW),
  ]),
  sort: z.object({ column: z.string(), direction: z.enum(["asc", "desc"]) }).optional(),
});
