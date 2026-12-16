import type { Cell, Row } from "../result.js";
import { normalize, SourceError, weekdayLabels, type Source, type References } from "./contract.js";

type Filters = Record<string, unknown>;
const dateValue = (value: unknown) => {
  if (value === undefined) return undefined;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\d$/u.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new SourceError("Use de e ate em AAAA-MM-DD.");
  return value;
};
const equals = (left: Cell | undefined, right: unknown) =>
  left === right ||
  (typeof left === "string" && typeof right === "string" && normalize(left) === normalize(right));
function dayFilter(value: string) {
  const day = normalize(value).replace(/[- ]feira$/u, "");
  if (!weekdayLabels.some((label) => normalize(label) === day))
    throw new SourceError("Informe um dia, por exemplo terça, em dias_da_turma.");
  return (cell: Cell) =>
    typeof cell === "string" && cell.split(", ").some((label) => normalize(label) === day);
}

function labelFilter(options: string[], term: string, stages?: ReadonlyMap<string, string>) {
  const label = (value: string) => normalize(stages?.get(value) ?? value);
  const key = normalize(term);
  const exact = options.filter((value) => normalize(value) === key || label(value) === key);
  if (exact.length || !stages) return exact;
  const phrase = (value: string) =>
    " " +
    value
      .split(/[^a-z0-9]+/u)
      .filter(Boolean)
      .join(" ") +
    " ";
  return options.filter(
    (value) => phrase(key).trim() !== "" && phrase(label(value)).includes(phrase(key)),
  );
}

function nameFilter(source: Source, filters: Filters, applied: Filters, refs: References) {
  const { nomeComeca, nomeContem, campoNome } = filters;
  if (nomeComeca === undefined && nomeContem === undefined && campoNome === undefined)
    return undefined;
  const term = nomeComeca ?? nomeContem;
  const ref = typeof term === "string" ? refs.personRef(term) : undefined;
  const field = campoNome ?? ref?.split("_")[0]?.toLowerCase();
  if (
    typeof field !== "string" ||
    source.columns[field]?.filter !== "person" ||
    typeof term !== "string" ||
    !term.trim() ||
    (nomeComeca !== undefined && nomeContem !== undefined)
  )
    throw new SourceError(
      "Use campoNome com a coluna de pessoa e um filtro nomeComeca ou nomeContem.",
    );
  if (ref) {
    delete applied.nomeContem;
    delete applied.nomeComeca;
    delete applied.campoNome;
    applied[field] = ref;
  }
  return (row: Row) => refs.matchesName(row[field] ?? null, term, nomeComeca !== undefined);
}

export function planFilters(source: Source, filters: Filters, refs: References) {
  const from = dateValue(filters.de);
  const to = dateValue(filters.ate);
  if (from && to && from > to) throw new SourceError("Intervalo invertido.");
  const applied = { ...filters };
  const byName = nameFilter(source, filters, applied, refs);
  const tests: ((row: Row) => boolean)[] = [];
  const categories = new Map<string, string>();
  const searches = new Map<string, (value: Cell) => boolean>();
  for (const [field, value] of Object.entries(filters)) {
    if (["de", "ate", "campoNome", "nomeContem", "nomeComeca"].includes(field)) continue;
    const column = source.columns[field];
    if (
      !column ||
      !Object.hasOwn(source.columns, field) ||
      (value !== null &&
        typeof value !==
          (column.type === "date" || column.type === "text" ? "string" : column.type))
    )
      throw new SourceError(
        "Filtro não aplicado: " +
          field +
          ". Use de, ate ou igualdade em " +
          Object.keys(source.columns).join(", "),
      );
    if (typeof value === "string" && column.filter === "person") {
      const ref = refs.personRef(value);
      if (!ref && /^(BUSCA|GRUPO)_\d+$/u.test(value)) {
        searches.set(field, (cell) => refs.matchesName(cell, value, false));
        continue;
      }
      applied[field] = ref ?? value;
    }
    if (typeof value === "string" && column.filter === "weekday") {
      const test = dayFilter(value);
      tests.push((row) => test(row[field] ?? null));
    } else if (
      typeof value === "string" &&
      (column.filter === "label" || column.filter === "stage")
    ) {
      categories.set(field, value);
    } else tests.push((row) => equals(row[field], applied[field]));
  }
  function select(rows: Row[]) {
    const base = rows.filter((row) => tests.every((test) => test(row)));
    let selected = base;
    for (const [field, test] of searches) {
      selected = selected.filter((row) => test(row[field] ?? null));
      applied[field] = [...new Set(selected.map((row) => row[field]))];
    }
    for (const [field, term] of categories) {
      const options = [
        ...new Set(base.map((row) => row[field]).filter((value) => typeof value === "string")),
      ];
      const matches = labelFilter(
        options,
        term,
        source.columns[field]?.filter === "stage" ? refs.stages : undefined,
      );
      if (options.length && !matches.length)
        throw new SourceError("Confira " + field + " entre " + options.slice(0, 30).join(", "));
      selected = selected.filter((row) => matches.includes(String(row[field])));
      applied[field] = matches.length > 1 ? matches : (matches[0] ?? term);
    }
    return { base, rows: byName ? selected.filter(byName) : selected, filters: applied };
  }
  return { from, to, select };
}
