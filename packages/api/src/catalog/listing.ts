import type { Capability } from "@lazuli/auth/capabilities";

import type { CatalogItem, ColumnType, JsonValue, PeriodKind } from "./definition.js";
import { inputJsonSchema } from "./input.js";
import { exportCapabilities } from "./export.js";
import { itemRefusal, missingCapability, offered, type CatalogSession } from "./run.js";

/*
 * The default catalog includes every offered item, even when refused. Only the allowed flag
 * varies by caller. The model adapter requests a narrower view before composing its own prefix.
 */

type ListedColumn = {
  name: string;
  label: string;
  type: ColumnType;
  identifiesPerson: boolean;
  requires: readonly Capability[];
};

export type CatalogEntry = {
  key: string;
  title: string;
  description: string;
  requires: readonly Capability[];
  period: PeriodKind;
  groupBy: { default: readonly string[]; min: number; max: number };
  dimensions: ListedColumn[];
  filters: {
    name: string;
    label: string;
    identifiesPerson?: true;
    values: readonly string[] | null;
    requires: readonly Capability[];
  }[];
  columns: ListedColumn[];
  /** Capabilities exporting a spreadsheet requires beyond viewing. */
  exportRequires: readonly Capability[];
  provenance: CatalogItem["provenance"];
  /** Omitted from the model projection because the full schema includes restricted fields. */
  inputSchema?: { [key: string]: JsonValue };
};

export type CatalogListing = {
  /**
   * Compact, deterministic text of every item offered, for a model prompt: the same bytes for
   * every profile and every call by default (no time, no caller), so the provider's prompt cache holds.
   */
  prompt: string;
  /** `allowed`: whether the session may run the item as a whole (gated parts may still be denied). */
  items: (CatalogEntry & { allowed: boolean })[];
};

function listed(name: string, column: CatalogItem["dimensions"][string]): ListedColumn {
  return {
    name,
    label: column.label,
    type: column.type,
    identifiesPerson: column.identifiesPerson === true,
    requires: column.requires ?? [],
  };
}

function entry(item: CatalogItem): CatalogEntry {
  const derived = Object.entries(item.derived ?? {}).map(([name, column]) => ({
    name,
    label: column.label,
    type:
      column.derive.kind === "change"
        ? item.measures[column.derive.of]!.type
        : ("percent" as const),
    identifiesPerson: false,
    requires: column.requires ?? [],
  }));
  return {
    key: item.key,
    title: item.title,
    description: item.description,
    requires: item.requires,
    provenance: item.provenance,
    period: item.period,
    groupBy: item.groupBy,
    dimensions: Object.entries(item.dimensions).map(([name, column]) => listed(name, column)),
    filters: Object.entries(item.filters).map(([name, filter]) => ({
      name,
      label: filter.label,
      ...(filter.identifiesPerson ? { identifiesPerson: true as const } : {}),
      values: filter.values ?? null,
      requires: filter.requires ?? [],
    })),
    columns: [
      ...Object.entries(item.measures).map(([name, column]) => listed(name, column)),
      ...derived,
    ],
    exportRequires: exportCapabilities(item),
    inputSchema: inputJsonSchema(item),
  };
}

const PERIOD_TEXT: Record<PeriodKind, string> = {
  months: "meses AAAA-MM",
  semester: "semestre",
  none: "sem período",
};

function gated(name: string, requires: readonly Capability[]): string {
  return requires.length === 0 ? name : `${name}[${requires.join("+")}]`;
}

function promptLine(item: CatalogEntry): string {
  const dimensions = item.dimensions
    .map((column) => gated(column.name, column.requires))
    .join(", ");
  const filters =
    item.filters
      .map((filter) =>
        gated(
          filter.values === null ? filter.name : `${filter.name}=${filter.values.join("|")}`,
          filter.requires,
        ),
      )
      .join(", ") || "nenhum";
  const columns = item.columns
    .map((column) => `${gated(column.name, column.requires)}:${column.type}`)
    .join(", ");
  return [
    `- ${item.key}: ${item.description}`,
    `  período: ${PERIOD_TEXT[item.period]}; agrupar: ${dimensions} (padrão ${item.groupBy.default.join(", ") || "nenhum"}); filtros: ${filters}`,
    `  colunas: ${columns}; requer: ${item.requires.join("+") || "perfil administrativo"}`,
  ].join("\n");
}

/** Listing entries are pure functions of the declarations; computed once per item. */
const entries = new WeakMap<CatalogItem, CatalogEntry>();
function cachedEntry(item: CatalogItem): CatalogEntry {
  let listedEntry = entries.get(item);
  if (listedEntry === undefined) {
    listedEntry = entry(item);
    entries.set(item, listedEntry);
  }
  return listedEntry;
}

/** The prompt text for a list of entries, in registry order, with no time or caller in it. */
export function catalogPrompt(entries: readonly CatalogEntry[]): string {
  return [
    "Itens do catálogo de leitura (nome[capacidade] marca o que exige uma capacidade extra):",
    ...entries.map((listedEntry) => promptLine(listedEntry)),
  ].join("\n");
}

type ListingSession = Pick<CatalogSession, "staffUser" | "client" | "offersPendingItems" | "items">;

/** Narrow the default listing for the model without changing the client's list/run surface. */
function modelEntries(
  session: ListingSession,
  items: CatalogListing["items"],
): CatalogListing["items"] {
  if (session.client !== "chat") return [];
  const visible = (field: { requires: readonly Capability[] }): boolean =>
    missingCapability(session, field.requires) === null;
  return items
    .filter((item) => item.allowed && item.provenance.kind !== "new-pending")
    .map(({ inputSchema: _schema, ...item }) => ({
      ...item,
      dimensions: item.dimensions.filter(visible),
      filters: item.filters.filter(visible),
      columns: item.columns.filter(visible),
    }));
}

/** The default listing includes refused items with their allowed flag. */
export function listCatalog(session: ListingSession, audience?: "model"): CatalogListing {
  const offeredItems = session.items
    .filter((item) => offered(session, item))
    .map((item) => ({
      ...cachedEntry(item),
      allowed: itemRefusal(session, item) === null,
    }));
  const items = audience === "model" ? modelEntries(session, offeredItems) : offeredItems;
  return { prompt: catalogPrompt(items), items };
}
