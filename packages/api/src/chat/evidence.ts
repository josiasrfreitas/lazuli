import type { Offer } from "./continuation.js";
import { authorizedFixed, type FixedRequest } from "./fixed-evidence.js";
import type { ModelMessage } from "ai";
import {
  calendarMonths,
  canonical,
  validateFacts,
  type CatalogResult,
  type FactRequest,
  type JsonValue,
  type Row,
} from "../agent-data/index.js";
import type { StaffUser } from "../trpc/context.js";

type Success = Extract<CatalogResult, { status: "ok" }>;
export type Evidence = {
  id?: string;
  private?: boolean;
  truncated?: boolean;
  origins?: Evidence["request"][];
  operation?: string;
  request: FactRequest | FixedRequest;
  today: string;
  displayed: boolean;
  offered?: Offer;
  fields: {
    name: string;
    label: string;
    unit: string;
    scope: string;
    additive?: boolean;
    population?: string;
  }[];
  axes: { name: string; label: string }[];
  totals: Record<string, number>;
  rows: Row[];
  coverage?: NonNullable<Success["analysis"]>["coverage"];
  excludedStudents?: number | undefined;
  omitted: number;
  withheld: number;
};
export type Reading = {
  trace?: {
    sources: Record<
      string,
      { axes: Evidence["axes"]; groups: Row[]; origins: Evidence["request"][]; operation?: string }
    >;
    groups?: Record<string, string[]>;
    operation: import("./compose.js").Composition;
    cells: Record<string, string[]>[];
  };
  result: Success;
  evidence: Evidence;
  offers?: Offer[];

  fixed?: { title: string; input: Record<string, JsonValue>; callId: string };
};

function scope(name: string): string {
  if (name === "parcela.taxa_recebimento") return "vencimentos até hoje, pagamentos até hoje";
  if (name.startsWith("parcela.")) return "vencimentos inclusive futuros";
  if (name.startsWith("pagamento.")) return "movimentos até hoje";
  return "período solicitado ou base completa conforme a medida";
}

function visibility(result: Success): Pick<Evidence, "truncated" | "private"> {
  return {
    ...(result.model.truncated ? { truncated: true } : {}),
    ...(result.columns.some((column) => column.identifiesPerson) ? { private: true } : {}),
  };
}
export function evidenceFor(
  request: FactRequest,
  { result, today }: { result: Success; today: string },
): Evidence {
  const { model, analysis } = result;
  const rows = model.rows ?? [];
  const withheld = model.withheld ?? 0;
  return {
    request,
    ...visibility(result),
    today,
    displayed: false,
    ...coverageOf(analysis),
    axes: analysis?.dimensions.map(({ name, label }) => ({ name, label })) ?? [],
    fields: [
      ...(analysis?.measures ?? []).map(({ name, label, unit }) => ({
        name,
        label,
        unit,
        scope:
          request.filters.some((filter) => filter.value === "OVERDUE") &&
          name.startsWith("parcela.")
            ? "vencimentos em atraso"
            : scope(name),
      })),
      ...(analysis?.formulas ?? []).map(({ name, formula, unit }) => ({
        name,
        label: formula,
        unit,
        scope: "cálculo",
      })),
    ],
    totals:
      model.totals ??
      Object.fromEntries(
        model.columns.flatMap((field) =>
          field.name && field.sum !== undefined ? [[field.name, field.sum]] : [],
        ),
      ),
    rows,
    omitted: Math.max(0, model.rowCount - rows.length - withheld),
    withheld,
  };
}

// Includes escaping for JSON embedded in the provider's user message.
export const RESULT_BYTES = 32_000;
export function completeReadings(readings: Reading[]): boolean {
  const size = Buffer.byteLength(
    JSON.stringify(JSON.stringify(readings.map((reading) => reading.evidence))),
  );
  return size <= RESULT_BYTES;
}

export function historyEvidence(messages: ModelMessage[]): Evidence[] {
  return messages.flatMap((message) => {
    if (
      message.role !== "assistant" ||
      typeof message.content !== "string" ||
      !message.content.startsWith('{"evidence":')
    )
      return [];
    const parsed = JSON.parse(message.content) as { evidence: Evidence[] };
    return parsed.evidence;
  });
}

export function authorizedEvidence(value: string, access: StaffUser): Evidence | null {
  try {
    const data = JSON.parse(value) as Evidence;
    for (const origin of data.origins ?? []) {
      const allowed =
        origin.dataset === "fixed"
          ? authorizedFixed(origin, access)
          : validateFacts({ staffUser: access, client: "chat" }, origin as JsonValue);
      if (!allowed) return null;
    }
    if (
      data.offered &&
      !validateFacts({ staffUser: access, client: "chat" }, data.offered.plan as JsonValue)
    )
      return null;
    if (data.request.dataset === "fixed")
      return authorizedFixed(data.request, access) ? data : null;
    const request = validateFacts({ staffUser: access, client: "chat" }, data.request as JsonValue);
    return request ? { ...data, request } : null;
  } catch {
    return null;
  }
}

function cut(request: Evidence["request"]): string {
  if (request.dataset === "fixed")
    return JSON.stringify([
      request.key,
      request.groupBy.toSorted(),
      request.period,
      request.filters,
      request.sort,
      request.limit,
    ]);
  return JSON.stringify({
    axes: request.groupBy.map(canonical).toSorted(),
    period: request.period ? calendarMonths(request.period) : null,
    filters: request.filters.toSorted((left, right) => left.column.localeCompare(right.column)),
    expressions: request.expressions,
    sort: request.sort,
    limit: request.limit,
  });
}
export function alreadyShown(next: Evidence, previous: Evidence[]): boolean {
  return previous.some(
    (item) =>
      !item.operation &&
      !next.operation &&
      item.displayed &&
      cut(item.request) === cut(next.request) &&
      next.request.measures.every((name) => item.request.measures.some((value) => value === name)),
  );
}

function coverageOf(
  analysis: Success["analysis"],
): Pick<Evidence, "coverage" | "excludedStudents"> {
  return { coverage: analysis?.coverage, excludedStudents: analysis?.excludedStudents };
}
