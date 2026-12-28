import { CalculationError } from "../codes.js";
import { rejectAmbiguous } from "./ambiguous-column.js";
import { UnusedResults } from "./unused-results.js";
import { civilDate } from "./dates.js";
import type { JsonValue } from "../../catalog/definition.js";
import { checkMeasure, copy, joinOrigins, distinctRow, derive } from "./lineage.js";
import { installments, tracksInstallments } from "./installments.js";
import { additiveColumns, measures, metricUnit, told } from "./units.js";

import type { Cell, Result, Row } from "../result.js";
export const guide =
  'steps é um array JSON em texto, iniciado em ids[0]. Exemplos de passos (use só os necessários): {"op":"filter","column":"vagas","test":"gt","value":0} (eq ne gt gte lt lte in contains), {"op":"sort","column":"vagas","direction":"desc","limit":5}, {"op":"select","columns":["turma"]}, {"op":"distinct","by":["aluno"]}, {"op":"join","right":"r2","by":["turma"]} (rightBy opcional, kind inner ou left, colisões r2_nome), {"op":"group","by":["mes"],"metrics":{"total":"sum:valor","n":"count","pessoas":"distinct:aluno","media":"avg:valor"}} (min max também), {"op":"pivot","by":["turma","dia"],"axis":"mes","metric":"sum:valor"}, {"op":"totals","metrics":{"a":"r1:count","b":"r2:sum:valor"}} (fontes originais independentes, primeiro passo), {"op":"share","column":"total","as":"pct"} (percentual, by opcional, base opcional para dividir por outra coluna), {"op":"diff","column":"fim","base":"inicio","as":"delta"} (variation para %, base @prev para linha anterior após sort), {"op":"period","column":"data","unit":"month","as":"mes"} (month YYYY-MM ou weekday MONDAY etc. para datas ISO).';
export type Filter = { op: "filter"; column: string; test: string; value: Cell | Cell[] };
type Step =
  | Filter
  | { op: "derive" | "compute"; column: string; expression: string }
  | { op: "sort"; column: string; direction?: string; limit?: number }
  | { op: "select"; columns: string[] }
  | { op: "distinct"; by: string[] }
  | { op: "join"; right: string; by: string[]; rightBy?: string[]; kind?: string }
  | { op: "totals"; metrics: Record<string, string> }
  | { op: "group"; by?: string[]; metrics: Record<string, string> }
  | { op: "pivot"; by?: string[]; axis: string; metric: string }
  | { op: "period"; column: string; unit: string; as?: string }
  | {
      op: "share" | "diff" | "variation";
      column: string;
      base?: string;
      by?: string[];
      as?: string;
    };
import {
  check,
  safe,
  pick,
  key,
  grouped,
  stepMetric as metric,
  compare,
  round,
  num,
} from "./metrics.js";
import { matchesFilter, onBusinessDay, validateFilter } from "./filter.js";
import { validate, arithmeticValue, parseArithmetic } from "./shorthand.js";
const maxRows = 30_000;
const maxColumns = 256;
const maxAxes = 3;
const maxLabels = 128;

const monthWidth = 7;
const percent = 100;

type Relative = Extract<Step, { op: "share" | "diff" | "variation" }>;
export type Output = {
  additive?: string[] | undefined;
  partial?: boolean;
  limited?: boolean;
  splitTie?: boolean;
  omitInstallments?: boolean;
  narrowed?: boolean;
  rows: Row[];
  names: string[];
  descriptions: Map<string, string>;
  known: Map<string, string | undefined>;
  grand: Row | undefined;
  groupKeys: string[];
  included: string[] | undefined;
};
export function steps(
  list: JsonValue[],
  {
    tables,
    signal,
    groupFilters,
  }: { tables: Result[]; signal: AbortSignal | undefined; groupFilters: ReadonlySet<object> },
): Output {
  const runner = new StepRunner(tables, signal);
  for (const [index, step] of (list as Step[]).entries()) {
    signal?.throwIfAborted();
    try {
      runner.apply(step, index);
    } catch (error) {
      if (!(error instanceof CalculationError)) throw error;
      throw new CalculationError(error.code, "Passo " + (index + 1) + ". " + error.message);
    }
    if (step.op === "filter" && groupFilters.has(step)) runner.groupColumns.add(step.column);
  }
  return runner.output();
}
/** A count of rows adds up, and so does a sum of what already did. */
function additiveMetric(spec: string, additive: readonly string[]): boolean {
  const [op, column] = spec.split(":");
  return op === "count" || (op === "sum" && additive.includes(column ?? ""));
}
class StepRunner {
  private readonly used = new Set<string>();
  readonly groupColumns = new Set<string>();
  private readonly descriptions = new Map<string, string>();
  private readonly known: Map<string, string | undefined>;
  private additive: string[];
  private grand: Row | undefined;
  private groupKeys: string[] = [];
  private included: string[] | undefined;
  private names: string[];
  private tracking: boolean;
  private rows: Row[];
  private partial = false;
  private limited = false;
  private splitTie = false;
  private narrowed = false;
  private excluded = false;
  constructor(
    private readonly tables: Result[],
    private readonly signal: AbortSignal | undefined,
  ) {
    this.partial = tables.some((table) => table.partial);
    this.limited = tables.some((table) => table.limited);
    const first = tables[0]!;
    this.used.add(first.name);
    this.additive = first.additive ?? [];
    this.names = first.columns.map((column) => column.name);
    this.known = measures(first);
    this.rows = first.rows.map((row) => {
      this.checkCancellation();
      return copy(row, pick(row, this.names));
    });
    this.tracking = this.names.includes("parcela") || tracksInstallments(this.rows);
  }
  output(): Output {
    const unused = this.tables.map((table) => table.name).filter((id) => !this.used.has(id));
    if (unused.length > 0) throw new UnusedResults(unused);
    return {
      rows: this.rows,
      partial: this.partial || this.excluded,
      limited: this.limited,
      splitTie: this.splitTie,
      narrowed: this.narrowed,
      names: this.names,
      known: this.known,
      descriptions: this.descriptions,
      grand: this.grand,
      additive: this.additive,
      groupKeys: this.groupKeys,
      included: this.tracking ? installments(this.rows) : this.included,
    };
  }
  private source(id: string): Result {
    const table = this.tables.find((table) => table.name === id);
    check(
      table,
      "Inclua a fonte de right ou de totals em ids" +
        (/^r[1-9]\d*$/u.test(id) ? ": " + id : " com seu nome r1, r2 etc."),
    );
    this.used.add(id);
    return table;
  }
  private columns(cols: string[], right?: Result): string[] {
    const available = right ? right.columns.map((column) => column.name) : this.names;
    check(
      Array.isArray(cols) &&
        cols.every((columnName) => available.includes(columnName)) &&
        new Set(cols).size === cols.length,
      "Use colunas sem repetição dentre " +
        available.join(", ") +
        ". Após group só restam as chaves e métricas. Em join, colisões recebem o prefixo do id à direita.",
    );
    rejectAmbiguous(cols, { names: available, rows: right?.rows ?? this.rows });
    return cols;
  }

  apply(step: Step, index: number): void {
    validate(step, index);
    if (this.partial) this.noteSubset(step);
    if (this.tracking && ["group", "pivot", "totals"].includes(step.op)) {
      this.included = installments(this.rows);
      this.tracking = false;
    }
    switch (step.op) {
      case "filter": {
        this.applyFilter(step);
        break;
      }
      case "sort": {
        this.sort(step);
        break;
      }
      case "select":
      case "distinct": {
        this.project(step);
        break;
      }
      case "join": {
        this.join(step);
        break;
      }
      default: {
        this.derive(step, index);
      }
    }
    check(
      this.names.length <= maxColumns && new Set(this.names).size === this.names.length,
      "Nomes de saída repetidos ou mais de 256 colunas. Renomeie as métricas.",
    );
  }
  private derive(step: Step, index: number): void {
    switch (step.op) {
      case "compute":
      case "derive": {
        this.expression(step);
        break;
      }
      case "totals":
      case "group": {
        this.aggregate(step, index);
        break;
      }
      case "pivot": {
        this.pivot(step);
        break;
      }
      case "period": {
        this.period(step);
        break;
      }
      case "share":
      case "variation":
      case "diff": {
        this.relative(step);
        break;
      }
      default: {
        throw new CalculationError(
          "calc_steps_unknown_operation",
          "Operação desconhecida. Use filter, select, sort, join, period, group, distinct, totals, pivot, share, diff, variation ou compute. Para outras expressões use motor sql.",
        );
      }
    }
  }
  private applyFilter(step: Extract<Step, { op: "filter" }>): void {
    const columnName = step.column;

    if (
      (columnName === "dia_semana" || columnName === "dia_da_semana_do_registro") &&
      !this.names.includes(columnName) &&
      this.names.includes("dias_da_turma")
    )
      throw new CalculationError(
        "calc_date",
        "Use dias_da_turma para o dia de aula. Para o dia do registro, use period sobre data com unit weekday.",
      );
    this.columns([columnName]);
    validateFilter(step, this.rows);
    const filter = onBusinessDay(step);
    const previous = this.rows.length;
    this.rows = this.rows.filter((record) => {
      this.checkCancellation();
      return matchesFilter(filter, record);
    });
    this.checkEmptySubset();
    if (this.rows.length !== previous) {
      this.grand = undefined;
      if ((step.test === "ne" && step.value !== null) || this.groupScope(columnName))
        this.excluded = true;
    }
  }
  private checkEmptySubset(): void {
    if (this.partial && this.rows.length === 0)
      throw new CalculationError(
        "calc_partial_input",
        "O resultado contém apenas um recorte das linhas. Refaça a leitura completa antes de calcular.",
      );
  }
  private noteSubset(step: Step): void {
    this.checkEmptySubset();
    if (
      step.op === "filter" ||
      step.op === "pivot" ||
      (step.op === "group" && (step.by?.length ?? 0) > 0)
    )
      this.narrowed = true;
  }
  private groupScope(column: string): boolean {
    return (
      this.groupColumns.has(column) ||
      this.tables.some((table) =>
        table.coverage?.some((scope) =>
          /GRUPO_\d+/iu.test(JSON.stringify(scope.filters[column]) ?? ""),
        ),
      )
    );
  }
  private sort(step: Extract<Step, { op: "sort" }>): void {
    const columnName = step.column;
    this.columns([columnName]);
    check(["asc", "desc"].includes(step.direction ?? "asc"), "Use asc ou desc.");
    this.rows.sort((leftValue, rightValue) => {
      this.checkCancellation();
      return (
        (step.direction === "desc" ? -1 : 1) *
        compare(leftValue[columnName] ?? null, rightValue[columnName] ?? null)
      );
    });
    if (step.limit !== undefined) {
      check(Number.isInteger(step.limit) && step.limit > 0, "Use limite inteiro positivo.");
      if (this.rows.length > step.limit) {
        const last = this.rows[step.limit - 1]![columnName] ?? null;
        const next = this.rows[step.limit]![columnName] ?? null;
        if (compare(last, next) === 0) this.splitTie = true;
        this.partial = true;
        this.limited = true;
        this.grand = undefined;
      }
      this.rows = this.rows.slice(0, step.limit);
    }
  }
  private project(step: Extract<Step, { op: "select" | "distinct" }>): void {
    const { op } = step;
    this.names = this.columns(op === "select" ? step.columns : step.by);
    check(this.names.length, "Escolha ao menos uma coluna.");
    this.additive = this.additive.filter((name) => this.names.includes(name));
    if (op === "distinct") {
      const before = this.rows.length;
      this.rows = grouped(this.rows, { by: this.names, signal: this.signal }).map((groupRows) =>
        distinctRow(groupRows),
      );
      if (this.rows.length !== before) this.grand = undefined;
    }
    this.rows = this.rows.map((record) => copy(record, pick(record, this.names)));
  }
  private checkCancellation(): void {
    this.signal?.throwIfAborted();
  }
  private trackRight(rows: Row[]): void {
    this.tracking ||= tracksInstallments(rows);
  }
  private checkJoinCardinality(matches: Row[], measures: JoinMeasures): void {
    measures.track(matches);
    // A dropped row and a repeated row can leave the overall length unchanged.
    if (matches.length !== 1) this.grand = undefined;
  }
  private join(step: Extract<Step, { op: "join" }>): void {
    const right = this.source(step.right),
      by = this.columns(step.by),
      other = right.columns.map((columnName) => columnName.name),
      on = this.columns(step.rightBy ?? by, right);
    check(
      by.length > 0 && by.length === on.length && ["inner", "left"].includes(step.kind ?? "inner"),
      "Informe chaves correspondentes e kind inner ou left. Para totais independentes retire os joins e comece com totals.",
    );
    const extras = other
      .filter((fieldName) => !on.includes(fieldName))
      .map(
        (fieldName) =>
          [
            fieldName,
            this.names.includes(fieldName) ? right.name + "_" + fieldName : fieldName,
          ] as const,
      );
    const lookup = indexRows(right.rows, on);
    const trace = joinOrigins(extras);
    const joined: Row[] = [];
    const joinable = joinedMeasures(this.additive, right.additive);
    for (const row of this.rows) {
      this.checkCancellation();
      const matches = lookup.get(key(row, by)) ?? (step.kind === "left" ? [{}] : []);
      this.checkJoinCardinality(matches, joinable);
      check(joined.length + matches.length <= maxRows, "Junção grande. Agrupe antes pelas chaves.");
      for (const match of matches) {
        joined.push(
          trace([row, match], {
            ...row,
            ...Object.fromEntries(
              extras.map(([fieldName, out]) => [out, match[fieldName] ?? null]),
            ),
          }),
        );
      }
    }
    this.additive = joinable.columns(extras);
    this.rows = joined;
    this.trackRight(right.rows);
    const rightUnits = measures(right);
    for (const [name, out] of extras) this.known.set(out, rightUnits.get(name));
    this.names = [...this.names, ...extras.map((pair) => pair[1])];
  }
  private aggregate(step: Extract<Step, { op: "totals" | "group" }>, index: number): void {
    const { op } = step;
    const totals = op === "totals";
    check(!totals || index === 0, "Use totals no primeiro passo com as fontes originais.");
    // totals replaces the starting rows with metrics over explicit source ids.
    if (totals) this.used.clear();
    const by = totals ? [] : this.columns(step.by ?? []);
    check(
      step.metrics && typeof step.metrics === "object" && Object.keys(step.metrics).length > 0,
      "Informe metrics com nomes de saída.",
    );
    const metrics = Object.entries(step.metrics).map(([name, spec]) => {
      check(safe(name) && typeof spec === "string", "Use nome simples e métrica textual.");
      if (!totals) {
        checkMeasure(this.rows, { spec, name });
        return [name, metric(spec, this.names)] as const;
      }
      const [id, ...parts] = spec.split(":");
      const table = this.source(id!);
      checkMeasure(table.rows, { spec: parts.join(":"), name });
      const fn = metric(
        parts.join(":"),
        table.columns.map((columnName) => columnName.name),
      );
      return [name, () => fn(table.rows)] as const;
    });

    const inputs = this.additive;
    const addsUp = ([name, spec]: [string, string]): boolean => {
      if (!totals) return additiveMetric(spec, inputs) || this.disjoint(name, spec);
      const [id, ...parts] = spec.split(":");
      return additiveMetric(parts.join(":"), additiveColumns(this.source(id!)));
    };
    this.groupKeys = by;
    this.grand =
      by.length > 0
        ? Object.fromEntries(metrics.map(([name, fn]) => [name, fn(this.rows)]))
        : undefined;
    this.rows = grouped(this.rows, { by, signal: this.signal }).map((groupRows) => ({
      ...pick(groupRows[0] ?? {}, by),
      ...Object.fromEntries(metrics.map(([name, fn]) => [name, fn(groupRows)])),
    }));
    this.additive = Object.entries(step.metrics)
      .filter((metric) => addsUp(metric))
      .map(([name]) => name);
    const next = Object.entries(step.metrics).map(([name, spec]) => {
      const [id, ...parts] = spec.split(":");
      return [
        name,
        totals
          ? metricUnit(parts.join(":"), measures(this.source(id!)))
          : metricUnit(spec, this.known),
      ] as const;
    });
    for (const [name, unit] of next) this.known.set(name, unit);
    this.names = [...by, ...metrics.map((match) => match[0])];
  }
  /** Distinct counts add up when nobody was counted in two groups. */
  private disjoint(name: string, spec: string): boolean {
    const whole = this.grand?.[name];
    return (
      spec.startsWith("distinct:") &&
      typeof whole === "number" &&
      this.rows.reduce((sum, row) => sum + num(row[name]), 0) === whole
    );
  }
  private pivot(step: Extract<Step, { op: "pivot" }>): void {
    const by = this.columns(step.by ?? []);
    this.columns([...by, step.axis]);
    check(by.length <= maxAxes, "Use até três eixos de linha e um de coluna.");
    const fn = metric(step.metric, this.names);
    checkMeasure(this.rows, { spec: step.metric, name: "pivot" });

    this.grand = undefined;
    const labels = [...new Set(this.rows.map((record) => record[step.axis] ?? null))];
    check(
      labels.length > 0 && labels.length <= maxLabels,
      "Restrinja os valores do eixo de coluna a 1–128.",
    );
    const aliases = labels.map((_label, position) => "p" + position);
    this.rows = grouped(this.rows, { by, signal: this.signal }).map((groupRows) => ({
      ...pick(groupRows[0] ?? {}, by),
      ...Object.fromEntries(
        labels.map((label, position) => [
          aliases[position]!,
          fn(groupRows.filter((record) => (record[step.axis] ?? null) === label)),
        ]),
      ),
    }));
    for (const alias of aliases) this.known.set(alias, metricUnit(step.metric, this.known));
    this.additive = additiveMetric(step.metric, this.additive) ? aliases : [];
    this.names = [...by, ...aliases];
    // Return labels separately so that pivot this.columns are reusable as identifiers.
    for (let position = 0; position < labels.length; position++)
      this.descriptions.set(aliases[position]!, String(labels[position]));
  }
  private period(step: Extract<Step, { op: "period" }>): void {
    const columnName = step.column;
    this.columns([columnName]);
    const out = step.as ?? step.unit;
    check(
      ["month", "weekday"].includes(step.unit) && safe(out) && !this.names.includes(out),
      "Use month ou weekday e nome novo em as.",
    );
    this.rows = this.rows.map((row) => {
      const itemValue = row[columnName];
      if (itemValue === undefined || itemValue === null) return copy(row, { ...row, [out]: null });
      check(
        typeof itemValue === "string" && /^\d{4}-\d{2}-\d{2}/u.test(itemValue),
        "Use uma data ISO.",
      );
      const date = civilDate(itemValue);
      const day = new Date(date);
      return copy(row, {
        ...row,
        [out]:
          step.unit === "month"
            ? date.slice(0, monthWidth)
            : ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][
                day.getUTCDay()
              ]!,
      });
    });
    this.names = [...this.names, out];
  }
  // Accept only arithmetic with a defined unit and lineage. Never evaluate free-form code.
  private expression({
    column: out,
    expression,
  }: Extract<Step, { op: "compute" | "derive" }>): void {
    const { scale, column, operator, base } = parseArithmetic(expression);
    if (scale || (operator === "-" && safe(base))) {
      this.relative({ op: scale ? "share" : "diff", column, base, as: out });
      return;
    }
    const ratio = operator === "/";
    check(
      ratio ? safe(base) && this.known.get(base) === "count" : Number.isSafeInteger(Number(base)),
      "Divida por uma coluna de contagem. Para média use avg:coluna, sem dividir reais por 100.",
    );
    const inputs = this.columns(ratio ? [column, base] : [column]);
    if (ratio) checkRelative(this.rows, { op: "share", column, base });
    check(safe(out) && !this.names.includes(out), "Escolha column com nome novo.");
    this.rows = this.rows.map((record) => {
      this.checkCancellation();
      const result = arithmeticValue(record, { column, base, ratio });
      return derive(record, { output: out, inputs, value: result });
    });
    this.known.set(out, this.known.get(column));
    this.names = [...this.names, out];
  }
  private relative(step: Extract<Step, { op: "share" | "diff" | "variation" }>): void {
    const columnName = step.column;
    const { op } = step;
    this.columns([columnName]);
    const out = step.as ?? op;
    check(safe(out) && !this.names.includes(out), "Escolha as com nome novo.");
    if ((op !== "share" || step.base !== undefined) && step.base !== "@prev")
      this.columns([step.base!]);
    const by = this.columns(step.by ?? []);
    this.checkUnits(step);
    this.known.set(out, op === "diff" ? this.known.get(columnName) : "%");
    checkRelative(this.rows, step);
    const computed = this.relativeValues(step, { by, output: out });
    this.rows = this.rows.map((record) => computed.get(record)!);
    this.names = [...this.names, out];
    this.addShares(step, { by, out });
  }
  /** Shares of one total add up to it; those of each group, or of another column, do not. */
  private addShares(
    { op, base, column }: Relative,
    { by, out }: { by: string[]; out: string },
  ): void {
    const parts = op === "share" && base === undefined && by.length === 0;
    if (parts && this.additive.includes(column)) this.additive = [...this.additive, out];
  }
  private relativeValues(
    step: Relative,
    { by, output }: { by: string[]; output: string },
  ): Map<Row, Row> {
    const { op, column: columnName } = step;
    const shareTotal = op === "share" && step.base === undefined;
    const computed = new Map<Row, Row>();
    const inputs = operands(step);
    for (const group of grouped(this.rows, { by, signal: this.signal })) {
      const total = shareTotal ? metric("sum:" + columnName, this.names)(group) : null;
      for (const [position, record] of group.entries()) {
        this.checkCancellation();
        const previous = step.base === "@prev" ? group[position - 1] : undefined;
        const base = step.base === "@prev" ? previous?.[columnName] : record[step.base!];
        computed.set(
          record,
          derive(record, {
            output,
            inputs,
            previous,
            value: relativeValue(step, {
              value: record[columnName],
              base: shareTotal ? total : base,
            }),
          }),
        );
      }
    }
    return computed;
  }
  private checkUnits({ column, base }: Relative): void {
    if (!base || base === "@prev") return;
    const [unit, other] = [this.known.get(column), this.known.get(base)];
    // Students over seats is a fair share; money over a percentage is not.
    if (unit !== other && told.has(unit ?? "") && told.has(other ?? ""))
      throw new CalculationError("calc_mixed_units", "Compare medidas da mesma unidade.");
  }
}
function relativeValue(
  { op }: Relative,
  { base, value }: { base: Cell | undefined; value: Cell | undefined },
): Cell {
  if (
    base === undefined ||
    base === null ||
    value === undefined ||
    value === null ||
    (op !== "diff" && base === 0)
  )
    return null;
  if (op === "diff") return round(num(value) - num(base));
  return round((percent * (num(value) - (op === "share" ? 0 : num(base)))) / num(base));
}

function indexRows(rows: Row[], on: string[]): Map<string, Row[]> {
  const lookup = new Map<string, Row[]>();
  for (const row of rows) {
    if (on.some((fieldName) => (row[fieldName] ?? null) === null)) continue;
    const field = key(row, on);
    if (!lookup.has(field)) lookup.set(field, []);
    lookup.get(field)!.push(row);
  }
  return lookup;
}

// share without a base sums its own denominator. Other ratios use the
// indicated operands directly, including the preceding row for variation.
function checkRelative(rows: Row[], step: Relative): void {
  if (step.op === "diff" && step.base !== "@prev") return;
  checkMeasure(rows, { spec: "sum:" + step.column, name: step.op });
  if (step.base && step.base !== "@prev")
    checkMeasure(rows, { spec: "sum:" + step.base, name: step.op });
}

function operands({ column, base }: Relative): string[] {
  return base && base !== "@prev" ? [column, base] : [column];
}

type JoinMeasures = {
  track(matches: Row[]): void;
  columns(extras: readonly (readonly [string, string])[]): string[];
};
function joinedMeasures(left: string[], right: string[] = []): JoinMeasures {
  const seen = new Set<Row>();
  let repeatedLeft = false;
  let repeatedRight = false;
  return {
    track(matches: Row[]) {
      repeatedLeft ||= matches.length > 1;
      for (const match of matches) {
        repeatedRight ||= seen.has(match);
        seen.add(match);
      }
    },
    columns(extras: readonly (readonly [string, string])[]) {
      const kept = repeatedLeft ? [] : left;
      if (repeatedRight) return kept;
      return [...kept, ...extras.flatMap(([name, out]) => (right.includes(name) ? [out] : []))];
    },
  };
}
