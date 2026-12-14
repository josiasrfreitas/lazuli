import type { Capability } from "@lazuli/auth/capabilities";

import type { CatalogItem, ColumnType, JsonValue, PeriodKind } from "./definition.js";
import { inputJsonSchema } from "./input.js";
import { exportCapabilities } from "./export.js";
import { itemRefusal, offered, type CatalogSession } from "./run.js";

/*
 * The catalog as the model and the web application see it. Every item is listed for every
 * caller: the model's prompt must be the same bytes for every profile so the provider can cache
 * it, and a person without a capability should get the typed refusal rather than a model unaware
 * the data exists. Only `allowed` depends on the caller, and it is not part of the prompt.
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
    values: readonly string[] | null;
    requires: readonly Capability[];
  }[];
  columns: ListedColumn[];
  /** Capabilities exporting a spreadsheet requires beyond viewing. */
  exportRequires: readonly Capability[];
  provenance: CatalogItem["provenance"];
  inputSchema: { [key: string]: JsonValue };
};

export type CatalogListing = {
  /**
   * Compact, deterministic text of every item offered, for a model prompt: the same bytes for
   * every profile and every call (no time, no caller), so the provider's prompt cache holds.
   */
  prompt: string;
  /** `allowed`: whether the session may run the item as a whole (gated parts may still be denied). */
  items: (CatalogEntry & { allowed: boolean })[];
};

function listed(name: string, column: CatalogItem["measures"][string]): ListedColumn {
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

/** Every item offered to the session, with whether it may run each one as a whole. */
export function listCatalog(
  session: Pick<CatalogSession, "staffUser" | "client" | "offersPendingItems" | "items">,
): CatalogListing {
  const visible = session.items.filter((item) => offered(session, item));
  return {
    prompt: catalogPrompt(visible.map((item) => cachedEntry(item))),
    items: visible.map((item) => ({
      ...cachedEntry(item),
      allowed: itemRefusal(session, item) === null,
    })),
  };
}
