import { readCatalogExport, type CatalogExportData as Data } from "@lazuli/api/catalog-export";
import type { DatabaseClient, Prisma } from "@lazuli/db";
import { buildChartWorkbook, type ChartWorkbook } from "./chart-workbook.js";

export type RenderInput = { actor: string; raw: Prisma.JsonValue; now: Date };
export type Rendered = {
  bytes: Buffer;
  request: Prisma.InputJsonObject;
  writtenCapabilities: Data["writtenCapabilities"];
  systemOnly: boolean;
};
const percentScale = 100;
const monthLength = 7;
function workbookColumn(
  column: Data["columns"][number],
  rows: Data["rows"],
): ChartWorkbook["columns"][number] {
  const { name: key, label, type } = column;
  if (type === "date" && rows.some((row) => String(row[key]).length === monthLength))
    return { key, label, type: "text" };
  const formats = {
    date: "date",
    money: "money",
    category: "text",
    text: "text",
    percent: "percentage",
    number: "decimal",
  } as const;
  return { key, label, type: formats[type] };
}

function workbook({ request, rows, columns, totals, filters }: Data): ChartWorkbook {
  const percentages = columns.filter((column) => column.type === "percent");
  return {
    title: request.title,
    filters,
    totals,
    columns: columns.map((column) => workbookColumn(column, rows)),
    rows: rows.map((row) => {
      const values = { ...row };
      for (const { name } of percentages) {
        const value = row[name];
        if (typeof value === "number") values[name] = value / percentScale;
      }
      return values;
    }),
    chart: request.chart,
  };
}

export async function renderCatalog(
  db: DatabaseClient,
  { actor, raw, now }: RenderInput,
): Promise<Rendered> {
  const staffUser = await db.user.findFirst({
    where: { id: actor, isEnabled: true, deletedAt: null },
    select: { id: true, name: true, email: true, role: true, isEnabled: true },
  });
  if (!staffUser) throw new Error("EXPORT_ACCESS_DENIED");
  const data = await readCatalogExport({ db, staffUser, now }, raw);
  const { request, systemOnly, writtenCapabilities } = data;
  return {
    bytes: await buildChartWorkbook(workbook(data), new Date()),
    request: { ...request, systemOnly },
    writtenCapabilities,
    systemOnly,
  };
}
