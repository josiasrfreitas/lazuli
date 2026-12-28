import type { JsonValue } from "../../catalog/definition.js";
import type { Cell, Row } from "../result.js";
import {
  isReference,
  dateLength,
  normalize,
  SourceError,
  weekdays,
  type Source,
  type Column,
  type References,
} from "./contract.js";

type Filters = Record<string, JsonValue>;
type Context = { source: Source; refs: References; stageCodes?: ReadonlySet<string> | undefined };
type Selection = { base: Row[]; rows: Row[]; filters: Filters; notes: string[] };
type Plan = {
  people: ReadonlyMap<string, string>;
  from: string | undefined;
  to: string | undefined;
  select: (rows: Row[]) => Selection;
};
type Criteria = {
  applied: Filters;
  tests: ((row: Row) => boolean)[];
  categories: Map<string, string>;
  searches: Map<string, (cell: Cell) => boolean>;
};
const maxOptions = 30;
function suggestions(options: readonly string[]): string {
  const listed = options.slice(0, maxOptions).join(", ");
  const omitted = options.length - maxOptions;
  if (omitted <= 0) return listed;
  return (
    listed +
    (omitted === 1
      ? ". Ficou 1 opção de fora."
      : ". Ficaram " + String(omitted) + " opções de fora.")
  );
}
const dateValue = (value: JsonValue | undefined): string | undefined => {
  if (value === undefined) return;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\d$/u.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, dateLength) !== value
  )
    throw new SourceError("Use de e ate em AAAA-MM-DD.", "read_invalid_period");
  return value;
};
const equals = (left: Cell | undefined, right: JsonValue | undefined): boolean =>
  left === right ||
  (typeof left === "string" && typeof right === "string" && normalize(left) === normalize(right));
function dayFilter(value: string): (cell: Cell) => boolean {
  const day = normalize(value).replace(/[- ]feira$/u, "");
  if (!weekdays.acceptedValues.some((label) => normalize(label) === day))
    throw new SourceError(
      "Confira dias_da_turma entre " + suggestions(weekdays.acceptedValues),
      "read_unknown_value",
    );
  return (cell: Cell) =>
    typeof cell === "string" && cell.split(", ").some((label) => normalize(label) === day);
}

const phrase = (value: string): string =>
  " " +
  value
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
    .join(" ") +
  " ";
function ambiguousStage(options: string[]): never {
  throw new SourceError(
    "Estágio ambíguo. Use o rótulo completo entre " + suggestions(options),
    "read_ambiguous_stage",
  );
}

function uniqueStage(matches: string[]): string[] {
  if (matches.length > 1) ambiguousStage(matches);
  return matches;
}

function labelFilter(
  options: readonly string[],
  {
    term,
    stages,
    stageCodes,
  }: {
    term: string;
    stages: ReadonlyMap<string, string> | undefined;
    stageCodes: Context["stageCodes"];
  },
): string[] {
  const key = normalize(term);
  const exact = options.filter((value) => normalize(value) === key);
  if (!stages || exact.length > 0) return exact;
  const qualified = options.filter((value) => normalize(value).startsWith(key + " · "));
  if (qualified.length > 0) ambiguousStage(qualified);
  // A date or person filter can remove every row for a known code. In that
  // case never substitute another stage whose title happens to contain it.
  if (stageCodes?.has(key)) return [];
  const label = (value: string): string => normalize(stages.get(value) ?? value);
  const named = options.filter((value) => label(value) === key);
  if (named.length > 0) return uniqueStage(named);
  const part = phrase(key);
  if (!part.trim()) return [];
  return uniqueStage(
    options.filter((value) => phrase(normalize(value).split(" · ")[0] ?? "").includes(part)),
  );
}

function requireUnambiguous(term: string): void {
  if (/^PESSOA_AMBIGUA_\d+$/iu.test(term.trim()))
    throw new SourceError(
      "Há mais de uma pessoa. Escolha uma das referências oferecidas ou pergunte a qual pessoa se refere.",
      "read_ambiguous_person",
    );
}

function columnRole(source: Source, field: string): string {
  // A teacher can be the regular teacher, substitute or staff member on a school record.
  return (
    source.columns[field]?.personKind ??
    (field === "titular" || field === "substituto" ? "PROFESSOR" : field.toUpperCase())
  );
}

function forRole({ source, refs }: Context, [field, token]: [string, string]): string {
  const role = columnRole(source, field);
  if (role === "COLABORADOR" && refs.personIds(token).some((id) => refs.token(id, field) !== token))
    throw new SourceError(
      "Sem acesso à identificação desse colaborador nesta coluna.",
      "read_no_access",
    );
  if (role === "COLABORADOR" && token.startsWith("PROFESSOR_")) return token;
  if (token.startsWith(role + "_")) return token;
  const equivalent = refs.equivalentPerson?.(token, role);
  if (equivalent) return equivalent;
  const own = token.split("_")[0]!.toLowerCase();
  const hint = source.columns[own]?.filter === "person" ? " Use o filtro " + own + "." : "";
  throw new SourceError(`${token} não corresponde ao papel de ${field}.${hint}`, "read_wrong_role");
}

const invalidName = "Use campoNome com a coluna de pessoa e um filtro nomeComeca ou nomeContem.";
function nameTerm({ nomeComeca, nomeContem, campoNome }: Filters): string | null {
  if (nomeComeca === undefined && nomeContem === undefined && campoNome === undefined) return null;
  const term = nomeComeca ?? nomeContem;
  if (
    typeof term !== "string" ||
    !term.trim() ||
    (nomeComeca !== undefined && nomeContem !== undefined)
  )
    throw new SourceError(invalidName, "read_invalid_name_search");
  return term;
}
function planNameSearch(context: Context & Criteria): void {
  const { source, refs, applied, searches } = context;
  const term = nameTerm(applied);
  if (!term) return;
  const { campoNome, nomeComeca } = applied;
  requireUnambiguous(term);
  const ref = refs.personRef(term);
  const field = campoNome ?? ref?.split("_")[0]?.toLowerCase();
  if (typeof field !== "string" || source.columns[field]?.filter !== "person")
    throw new SourceError(invalidName, "read_invalid_name_search");
  if (Object.hasOwn(applied, field)) throw new SourceError(invalidName, "read_invalid_name_search");
  delete applied.nomeContem;
  delete applied.nomeComeca;
  delete applied.campoNome;
  if (ref) {
    applied[field] = forRole(context, [field, ref]);
    searches.set(field, (cell) => cell === applied[field]);
    return;
  }
  searches.set(field, (cell) => refs.matchesName(cell, term, nomeComeca !== undefined));
}
function selectPeople({ applied, searches }: Criteria, rows: Row[]): Row[] {
  let selected = rows;
  for (const [field, test] of searches) {
    selected = selected.filter((row) => {
      const cell = row[field];
      return typeof cell === "string" && test(cell);
    });
    if (!Object.hasOwn(applied, field)) {
      if (selected.length === 0)
        throw new SourceError(
          "Nenhuma pessoa encontrada para esse termo.",
          "read_person_not_found",
        );
      applied[field] = [...new Set(selected.map((row) => row[field] ?? null))];
    }
  }
  return selected;
}

function validate({ source }: Context, [field, value]: [string, JsonValue]): Column {
  const column = source.columns[field];
  if (
    !column ||
    !Object.hasOwn(source.columns, field) ||
    (value !== null &&
      typeof value !== (column.type === "date" || column.type === "text" ? "string" : column.type))
  )
    throw new SourceError(
      "Filtro não aplicado: " +
        (/^[a-z_]+$/u.test(field) ? field : "campo inválido") +
        ". Use de, ate ou igualdade em " +
        suggestions(Object.keys(source.columns)),
      "read_unknown_filter",
    );
  return column;
}
function addCriterion(context: Context & Criteria, [field, value]: [string, JsonValue]): void {
  const { refs, tests, applied, searches, categories } = context;
  const column = validate(context, [field, value]);
  if (typeof value !== "string") {
    tests.push((row) => equals(row[field], value));
    return;
  }
  if (column.filter === "document" && !/^DOCUMENTO_\d{1,6}$/u.test(value))
    throw new SourceError("Use o apelido do documento ou nulo.", "read_invalid_reference");
  if (column.filter === "person") {
    requireUnambiguous(value);
    const ref = refs.personRef(value);
    if (!ref) {
      delete applied[field];
      searches.set(field, (cell) => refs.matchesName(cell, value, false));
      return;
    }
    applied[field] = forRole(context, [field, ref]);
  }
  if (column.filter === "weekday") {
    const test = dayFilter(value);
    tests.push((row) => test(row[field] ?? null));
  } else if (column.filter === "label" || column.filter === "stage") {
    categories.set(field, value);
  } else tests.push((row) => equals(row[field], applied[field]));
}
function unknownCategory(
  field: string,
  { options, stage }: { options: readonly string[]; stage: boolean },
): never {
  const warning = stage ? "Nível sem correspondência neste recorte. Não substitua por outro. " : "";
  throw new SourceError(
    warning + "Confira " + field + " entre " + suggestions(options),
    "read_unknown_value",
  );
}

function selectCategories(
  context: Context & Criteria,
  { base, rows }: { base: Row[]; rows: Row[] },
): Row[] {
  const { source, refs, categories, applied } = context;
  let selected = rows;
  for (const [field, term] of categories) {
    const options = source.columns[field]?.acceptedValues ?? [
      ...new Set(base.map((row) => row[field]).filter((value) => typeof value === "string")),
    ];
    const stages = source.columns[field]?.filter === "stage" ? refs.stages : undefined;
    const matches = labelFilter(options, {
      stageCodes: context.stageCodes,
      term,
      stages,
    });
    if (options.length > 0 && matches.length === 0)
      unknownCategory(field, { options, stage: Boolean(stages) });
    selected = selected.filter((row) => {
      const value = row[field];
      return typeof value === "string" && matches.includes(value);
    });
    applied[field] = matches.length > 1 ? matches : (matches[0] ?? term);
  }

  return selected;
}
function validateReferences(source: Source, filters: Filters): void {
  for (const [key, value] of Object.entries(filters)) {
    if (source.columns[key]?.unit !== "reference" || value === null) continue;
    const values = Array.isArray(value) ? value : [value];
    if (!values.every((item) => typeof item === "string" && isReference(item)))
      throw new SourceError("Referência inválida.", "read_invalid_reference");
  }
}

// Inspect the visible period before any other criterion can hide a person's role.
function personNotes(
  { source, people }: Pick<Context, "source"> & Pick<Plan, "people">,
  rows: Row[],
): string[] {
  const notes: string[] = [];
  for (const [field, token] of people) {
    const appears = (key: string): boolean => rows.some((row) => row[key] === token);
    if (appears(field)) continue;
    const other = Object.keys(source.columns).find(
      (key) => source.columns[key]?.filter === "person" && appears(key),
    );
    if (other)
      throw new SourceError(
        `${token} não aparece em ${field}; aparece em ${other}. Use o filtro ${other}.`,
        "read_wrong_role",
      );
    notes.push(`${token} não aparece neste assunto no período consultado.`);
  }
  return notes;
}

export function planFilters(context: Context, filters: Filters): Plan {
  const from = dateValue(filters.de);
  const to = dateValue(filters.ate);
  if (from && to && from > to) throw new SourceError("Intervalo invertido.", "read_invalid_period");
  const applied = { ...filters };

  const criteria: Criteria & Context = {
    ...context,
    applied,
    tests: [],
    categories: new Map(),
    searches: new Map(),
  };
  planNameSearch(criteria);
  for (const entry of Object.entries(filters)) {
    if (!["de", "ate", "campoNome", "nomeContem", "nomeComeca"].includes(entry[0]))
      addCriterion(criteria, entry);
  }
  function select(rows: Row[]): Selection {
    validateReferences(context.source, applied);
    const notes = personNotes({ source: context.source, people }, rows);
    const base = rows.filter((row) => criteria.tests.every((test) => test(row)));
    const selected = selectCategories(criteria, { base, rows: selectPeople(criteria, base) });
    validateReferences(context.source, applied);
    return { base, rows: selected, filters: applied, notes };
  }
  const people = new Map<string, string>();
  for (const [key, value] of Object.entries(applied)) {
    if (context.source.columns[key]?.filter === "person" && typeof value === "string")
      people.set(key, value);
  }
  return { from, to, select, people };
}
