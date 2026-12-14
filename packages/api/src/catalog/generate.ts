import type { Capability } from "@lazuli/auth/capabilities";
import type { CatalogExportRequest } from "./spec.js";
import type { ResultColumn } from "./shape.js";
import type { Row } from "./definition.js";
import type { Context } from "../trpc/context.js";
import { catalogSession, catalogClient } from "./client.js";
import { planExport } from "./export.js";
import { catalogExportSchema } from "./spec.js";
import type { AppliedPeriod } from "./definition.js";

function periodFilter(period: AppliedPeriod): { label: string; value: string }[] {
  if (period.kind === "none") return [];
  if (period.kind === "months")
    return [{ label: "Período", value: period.from + " a " + period.to }];
  return [{ label: "Semestre", value: period.name }];
}

export type CatalogExportData = {
  request: CatalogExportRequest;
  rows: Row[];
  columns: ResultColumn[];
  filters: { label: string; value: string }[];
  totals: string[];
  writtenCapabilities: Capability[];
  systemOnly: boolean;
};
export async function readCatalogExport(
  ctx: Context,
  raw: Parameters<typeof catalogExportSchema.parse>[0],
): Promise<CatalogExportData> {
  const request = catalogExportSchema.parse(raw);
  const session = catalogSession(ctx, ctx.client ?? "app");
  const plan = planExport(session, request);
  if (plan.status !== "allowed") throw new Error("EXPORT_ACCESS_DENIED");
  const result = await catalogClient(session).run(request.key, request.input);
  if (result.status !== "ok") throw new Error("EXPORT_READ_FAILED");
  const filters = periodFilter(result.period);
  for (const [key, value] of Object.entries(plan.input.filters ?? {})) {
    if (value !== undefined) filters.push({ label: plan.item.filters[key]!.label, value });
  }
  return {
    request,
    filters,
    columns: result.columns,
    rows: result.rows,
    totals: result.columns
      .filter(({ name }) => plan.item.measures[name]?.additive)
      .map(({ name }) => name),
    writtenCapabilities: plan.writtenCapabilities,
    systemOnly: plan.systemOnly,
  };
}
