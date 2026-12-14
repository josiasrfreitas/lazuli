import type { CatalogClient } from "../../catalog/client.js";
import type { CatalogEntry } from "../../catalog/listing.js";
const periods = { months: "{from,to} AAAA-MM", semester: "{semester}", none: "—" };

function line(item: CatalogEntry): string {
  const filters = item.filters.map(({ name, values }) =>
    values ? `${name}(${values.join("|")})` : name,
  );
  const dimensions = item.dimensions.map(({ name }) => name);
  const columns = item.columns.map(({ name, type }) => `${name}:${type}`);
  const { min, max, default: defaults } = item.groupBy;
  return [
    item.key + ": " + item.title,
    periods[item.period],
    `groupBy[${min}..${max}] ${dimensions.join(",")} padrão [${defaults.join(",")}]`,
    "filters " + (filters.join(",") || "—"),
    columns.join(","),
  ].join(" | ");
}

/** Cacheable prefix in registry order, with no clock, request or person identifiers. */
export function compactListing(client: CatalogClient): string {
  const entries = client.list("model").items;
  if (entries.length === 0) return "";
  return [
    "input opcional por campo: period, groupBy (lista), filters (objeto de textos), sort {column,direction:asc|desc}, limit (1..5000). — indica campo indisponível.",
    ...entries.map((item) => line(item)),
  ].join("\n");
}
