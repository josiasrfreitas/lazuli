import { CalculationError } from "../codes.js";
import { AmbiguousColumn } from "./ambiguous-column.js";
import { UnusedResults } from "./unused-results.js";
import type { JsonValue } from "../../catalog/definition.js";
import type { Column, Result, Row, Results } from "../result.js";
import { coverage, OutOfScope, source } from "./coverage.js";
import { steps, guide, type Output } from "./steps.js";
import { origin, projectOrigins, joined, retainJoinMarker } from "./lineage.js";
import { normalizeSteps, groupInputs } from "./shorthand.js";
import { qualifyColumns } from "./qualified.js";
import { assertStepLimits } from "./limits.js";
import { displayGroups } from "./groups.js";
import { additiveColumns, label, told } from "./units.js";
import type { Context, Engine, Input } from "./contract.js";
import { VerificationUnavailable } from "./verification-unavailable.js";
import { Busy } from "./busy.js";
import { maxSql } from "./workspace.js";
import { runSql } from "./sql.js";
const maxInputs = 10;
const both = (engine: Engine): boolean => engine !== "sql" && engine !== "steps";
export function description(engine: Engine): string {
  const common =
    "Confira recorte e unidade. _reais já é R$, nunca divida por 100. Omita :nome e :unidade da coluna. ";
  const closed =
    'steps é um array JSON em texto a partir de ids[0]. group reúne períodos disjuntos da mesma lista com filtros iguais. Contas independentes começam com {"op":"totals","metrics":{"a":"r1:count","b":"r2:count"}}. sum de booleanos conta true. Filtro eq/ne/in/contains/gt/gte/lt/lte/isnull/notnull. Ex.: [{"op":"filter","column":"saldo_reais","test":"gt","value":0},{"op":"group","by":["turma"],"metrics":{"n":"distinct:aluno","total_reais":"sum:saldo_reais","media_reais":"avg:saldo_reais"}},{"op":"sort","column":"total_reais","direction":"desc","limit":5}]. Para cruzar, ids ["r4","r7"]: [{"op":"join","right":"r7","by":["aluno"]}].';
  const sql =
    "sql é SELECT SQLite nos ids exatos, sem comentários. Use AS sem espaços ou acentos, AVG(coluna) para médias e 100.0 * parte / total só para percentuais.";
  if (!both(engine)) return common + (engine === "sql" ? sql : closed);
  return (
    common +
    "Prefira motor steps. Use motor sql se os passos não cobrem tudo ou falharam duas vezes. " +
    closed +
    " " +
    sql
  );
}
export function schema(engine: Engine): Record<string, JsonValue> {
  const ids = { type: "array", items: { type: "string" }, minItems: 1, maxItems: 10 };
  const steps = { type: "string", description: "Array de passos em texto JSON." };
  const sql = { type: "string", description: "SELECT SQLite." };
  return {
    type: "object",
    properties: both(engine)
      ? {
          ids,
          motor: { type: "string", enum: ["steps", "sql"] },
          steps,
          sql,
          motivo: {
            type: "string",
            description: "O que os passos não cobrem ou quais duas tentativas falharam.",
          },
        }
      : { ids, [engine]: engine === "sql" ? sql : steps },
    required: ["ids", both(engine) ? "motor" : engine],
    additionalProperties: false,
  };
}

function infer({ rows, names }: Output, base: Column[]): Column[] {
  return names.map((name) => {
    const old = base.find((column) => column.name === name);
    const value = rows.find((record) => (record[name] ?? null) !== null)?.[name];

    const type = cellType(value, old);
    return old && (old.type === type || (old.type === "date" && type === "text"))
      ? { ...old }
      : { name, type };
  });
}

function cellType(value: Row[string] | undefined, old?: Column): Column["type"] {
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "string") return "text";
  return old?.type ?? "text";
}
function selectEngine(input: Input, engine: Engine): "sql" | "steps" {
  const selected = both(engine) ? input.motor : engine;
  if (selected !== "steps" && selected !== "sql")
    throw new CalculationError("calc_engine", "Escolha motor steps ou sql. Comece por steps.");
  const permitted = new Set(["ids", selected, ...(both(engine) ? ["motor", "motivo"] : [])]);
  const extra = Object.keys(input).filter((field) => !permitted.has(field));
  if (extra.length > 0)
    throw new CalculationError(
      "calc_unused_field",
      "Campo não aplicado: " + extra.join(", ") + ". Passe os filtros dentro de " + selected + ".",
    );

  return selected;
}
export async function calculate(input: Input, context: Context): Promise<Result> {
  const { signal, engine } = context;
  signal?.throwIfAborted();
  const selected = selectEngine(input, engine);
  try {
    const tables = loadTables(input, context.results);
    if (selected === "sql")
      return await calculateSql(input, { tables, signal, groups: context.groups });
    assertStepLimits(tables, input.steps);
    const groupFilters = new Set<object>();
    const { list, chosen } = qualifyColumns(normalizeSteps(input.steps, tables), tables);
    const inputs = groupInputs(list, { tables, results: context.results });
    if (inputs !== tables) assertStepLimits(inputs, list);
    const raw = intersect(list, { tables: inputs, groups: context.groups, groupFilters });
    const covered = coverage(
      { steps: list },
      { tables: inputs, engine: selected, groups: context.groups },
    );
    return assemble(steps(raw, { tables: inputs, signal, groupFilters, chosen }), {
      tables,
      covered,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (!(error instanceof Error)) {
      if (!both(engine)) throw error;
      return explain(new Error("Falha de cálculo.", { cause: error }), { engine, selected });
    }
    return explain(error, { engine, selected });
  }
}
function explain(error: Error, { engine, selected }: { engine: Engine; selected: Engine }): never {
  if (
    error instanceof AmbiguousColumn ||
    error instanceof UnusedResults ||
    error instanceof Busy ||
    error instanceof OutOfScope ||
    error instanceof VerificationUnavailable
  )
    throw error;
  const message = error.message;
  if (!both(engine) || message.includes("foi cortado") || message.includes("ids presentes"))
    throw error;
  if (selected === "steps")
    throw new Error(
      message +
        " Corrija steps. Se a operação não couber ou já falhou duas vezes, use motor sql. " +
        guide,
      { cause: error },
    );
  throw new Error(message + " Corrija o SELECT ou use motor steps com os mesmos ids.", {
    cause: error,
  });
}

function loadTables(input: Input, results: Results): Result[] {
  const { ids } = input;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > maxInputs ||
    new Set(ids).size !== ids.length
  )
    throw new CalculationError(
      "calc_unknown_result",
      "Informe ids uma vez cada, de r1 até o último resultado disponível.",
    );
  return ids.map((id): Result => {
    const table = typeof id === "string" && /^r[1-9]\d*$/u.test(id) ? results.get(id) : undefined;
    if (!table || typeof id !== "string")
      throw new CalculationError(
        "calc_unknown_result",
        "Use somente ids presentes nesta conversa. Disponíveis: " + [...results.keys()].join(", "),
      );
    if (table.cut || table.total > table.rows.length)
      throw new CalculationError(
        "calc_cut_result",
        id + " foi cortado. Refaça a leitura com filtros mais específicos ou use indicadores.",
      );
    if (table.joined) retainJoinMarker(table.rows);
    return { ...table, additive: additiveColumns(table), name: id, coverage: source(table, id) };
  });
}
async function calculateSql(
  input: Input,
  {
    tables,
    signal,
    groups,
  }: { tables: Result[]; signal: AbortSignal | undefined; groups: Context["groups"] },
): Promise<Result> {
  if (typeof input.sql === "string" && /GRUPO_\d+/i.test(input.sql))
    throw new CalculationError(
      "calc_group",
      "Para recortar um grupo use steps filter com test eq sobre o resultado anterior.",
    );

  if (typeof input.sql !== "string")
    throw new CalculationError("calc_sql_invalid", "Informe sql com SELECT sobre os ids.");
  if (input.sql.length > maxSql)
    throw new CalculationError("calc_sql_denied", "Reduza o SELECT a 10 mil caracteres.");
  // The catalog annotates person columns. Leave quoted values and other identifiers intact.
  const sql = input.sql.replaceAll(
    /'(?:''|[^'])*'|"([a-zA-Z_]\w*):nome"/gu,
    (token, name: string | undefined) =>
      name &&
      tables.some((table) =>
        table.columns.some((column) => column.name === name && column.type === "text"),
      )
        ? name
        : token,
  );
  const normalized = { ...input, sql };
  coverage(normalized, { tables, engine: "sql", groups });
  const { output, covered } = await runSql(normalized, { sql, tables, signal, groups });
  return assemble(output, { tables, covered });
}
function assemble(
  output: Output,
  { tables, covered }: { tables: Result[]; covered: NonNullable<Result["coverage"]> },
): Result {
  const { rows, names, descriptions, known, grand, groupKeys, included } = output;
  const columns = infer(
    output,
    tables.flatMap((table) => table.columns),
  );
  for (const column of columns)
    if (descriptions.has(column.name)) column.description = descriptions.get(column.name)!;
  const labeled = label(
    {
      columns,
      rows: displayGroups(
        rows,
        groupKeys.filter((field) => names.includes(field)),
      ),
    },
    toldUnits(known, tables),
  );
  transferOrigins(output, labeled);
  const totals = grand
    ? Object.fromEntries(
        Object.entries(grand).map(([key, value]) => [
          labeled.columns[names.indexOf(key)]?.name ?? key,
          value,
        ]),
      )
    : undefined;
  const additive = labeled.columns
    .filter((_column, index) => output.additive?.includes(names[index]!))
    .map((column) => column.name);
  const installments = included ?? inheritedInstallments(output, tables);
  return {
    name: "calcular",
    ...joinMarker(labeled.rows),
    coverage: covered,
    ...subsetWarning(output, tables),
    ...(installments ? { installments } : {}),
    ...labeled,
    ...(additive.length > 0 ? { additive } : {}),
    ...hiddenMeasures(output, labeled.columns),
    ...(output.limited ? { limited: true as const } : {}),
    ...(totals ? { totals } : {}),
    total: rows.length,
    cut: false,
    filters: {
      ...Object.fromEntries(tables.map((table) => [table.name, table.filters])),
      ...(descriptions.size > 0 ? { pivo: Object.fromEntries(descriptions) } : {}),
    },
  };
}

/** Counts and hours are kept as lineage: the model reads them by their names, as before. */
function toldUnits(known: Output["known"], tables: Result[]): Output["known"] {
  const given = new Set(tables.flatMap((table) => table.columns.map((column) => column.unit)));
  return new Map([...known].filter(([, unit]) => unit && (told.has(unit) || given.has(unit))));
}
function hiddenMeasures({ known, names }: Output, columns: Column[]): Pick<Result, "measures"> {
  const hidden = columns.flatMap(({ name, type, unit }, index) => {
    const measure = known.get(names[index]!);
    return type === "number" && measure && !unit ? [[name, measure] as const] : [];
  });
  return hidden.length > 0 ? { measures: Object.fromEntries(hidden) } : {};
}

function isGroup(value: JsonValue): value is string {
  return typeof value === "string" && /^GRUPO_\d+$/i.test(value);
}
function isFilter(step: JsonValue): step is Input & { column: string } {
  return (
    !!step &&
    typeof step === "object" &&
    !Array.isArray(step) &&
    step.op === "filter" &&
    typeof step.column === "string"
  );
}
function intersect(
  list: JsonValue[],
  {
    tables,
    groups,
    groupFilters,
  }: { tables: Result[]; groups: Context["groups"]; groupFilters: Set<object> },
): JsonValue[] {
  return list.map((step) => {
    if (!isFilter(step)) return step;
    const values: JsonValue[] = Array.isArray(step.value) ? step.value : [step.value ?? null];
    if (!values.some((value) => isGroup(value))) return step;
    if (typeof step.test !== "string" || !["eq", "contains", "in"].includes(step.test))
      throw new CalculationError("calc_group", "Para selecionar um grupo use eq ou in.");
    const [, id, field] = /^(r\d+)_(.+)$/.exec(step.column) ?? [];
    const name = field ?? step.column;
    const table = tables.find(
      (table) => (!id || id === table.name) && table.columns.some((column) => column.name === name),
    );
    if (!table)
      throw new CalculationError(
        "calc_group",
        "Use uma coluna de pessoa da lista original para filtrar o grupo.",
      );
    const present = new Set(table.rows.map((record) => record[name]));
    const selected = values.flatMap<JsonValue>((itemValue) => {
      if (!isGroup(itemValue)) return [itemValue];
      const members = groups?.get(itemValue.toUpperCase());
      if (!members) throw new CalculationError("calc_group", "Grupo desconhecido nesta conversa.");
      return [...members].filter((member) => present.has(member));
    });
    const expanded = { ...step, test: "in", value: [...new Set(selected)] };
    groupFilters.add(expanded);
    return expanded;
  });
}

function transferOrigins(output: Output, labeled: Pick<Result, "rows" | "columns">): void {
  for (const [index, row] of labeled.rows.entries()) {
    const first = output.rows[index]!;
    if (first === row) continue;
    const fields = new Map(
      labeled.columns.map((column, position) => [
        column.name,
        origin(first, output.names[position]),
      ]),
    );
    projectOrigins(row, { first, fields, joined: false });
  }
}
function joinMarker(rows: Row[]): Pick<Result, "joined"> {
  return rows.some((row) => joined(row)) ? { joined: true } : {};
}
function subsetWarning(output: Output, tables: Result[]): Pick<Result, "partial" | "meaning"> {
  const marker = partialMarker(output, tables);
  if (!output.splitTie) return marker;
  const warning =
    "O limite cortou um empate. Recalcule sem esse limite para incluir todos os empatados.";
  return { ...marker, meaning: marker.meaning ? marker.meaning + " " + warning : warning };
}
function partialMarker(output: Output, tables: Result[]): Pick<Result, "partial" | "meaning"> {
  if (!output.partial) return {};
  const previous = tables.find(
    (table) => table.partial && table.meaning?.startsWith("Considera só as linhas de "),
  );
  if (previous?.meaning) return { partial: true, meaning: previous.meaning };
  if (!output.narrowed) return { partial: true };
  const source = tables.find((table) => table.partial) ?? tables[0]!;
  return {
    partial: true,
    meaning: "Considera só as linhas de " + source.name + ", que já era um recorte.",
  };
}
function inheritedInstallments(output: Output, tables: Result[]): string[] | undefined {
  return !output.omitInstallments && tables.length === 1 ? tables[0]?.installments : undefined;
}
