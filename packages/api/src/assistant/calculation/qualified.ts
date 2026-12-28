import type { JsonValue } from "../../catalog/definition.js";
import type { Result } from "../result.js";
import type { Input } from "./contract.js";

function object(value: JsonValue | undefined): value is Input {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function texts(value: JsonValue | undefined): string[] {
  return Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];
}
const columnLists = ["by", "columns"],
  single = ["column", "base", "axis"];

/**
 * Follows which columns exist after each step, so that `r1_situacao` can name the column that came
 * from r1 even where the join kept its short name. A column really called that always wins.
 */
class Names {
  private readonly aliases = new Map<string, string>();
  private readonly present: Set<string>;
  /** Short names said to be the left ones: the join does not ask about them again. */
  readonly chosen = new Set<string>();
  constructor(private readonly tables: Result[]) {
    const [first] = tables;
    this.present = new Set(first?.columns.map(({ name }) => name));
    for (const name of this.present) this.aliases.set(first!.name + "_" + name, name);
  }
  private name(value: string): string {
    const target = this.present.has(value) ? undefined : this.aliases.get(value);
    if (target === undefined) return value;
    this.chosen.add(target);
    return target;
  }
  private metric(spec: JsonValue): JsonValue {
    const [, op, column] = (typeof spec === "string" && /^(\w+):(\w+)$/u.exec(spec)) || [];
    return op && column ? op + ":" + this.name(column) : spec;
  }
  rewrite(step: Input): Input {
    const next = { ...step };
    for (const field of columnLists) {
      const list = step[field];
      if (Array.isArray(list))
        next[field] = list.map((one) => (typeof one === "string" ? this.name(one) : one));
    }
    for (const field of single) {
      const value = step[field];
      if (typeof value === "string" && !(field === "column" && step.expression !== undefined))
        next[field] = this.name(value);
    }
    if (typeof step.expression === "string")
      next.expression = step.expression.replaceAll(/\br\d+_\w+/gu, (value) => this.name(value));
    if (step.metric !== undefined) next.metric = this.metric(step.metric);
    if (object(step.metrics))
      next.metrics = Object.fromEntries(
        Object.entries(step.metrics).map(([name, spec]) => [name, this.metric(spec)]),
      );
    return next;
  }
  /** `step` already says the columns by the names they have. */
  after(step: Input): void {
    if (step.op === "join") {
      this.join(step);
      return;
    }
    if (step.op === "select") this.keep(texts(step.columns));
    if (step.op === "distinct" || step.op === "pivot") this.keep(texts(step.by));
    if (step.op === "group")
      this.keep(texts(step.by), object(step.metrics) ? Object.keys(step.metrics) : []);
    const made = step.as ?? (step.expression === undefined ? undefined : step.column);
    if (typeof made === "string") this.present.add(made);
  }
  private join(step: Input): void {
    const right = this.tables.find(({ name }) => name === step.right);
    if (!right) return;
    const by = texts(step.by);
    const on = step.rightBy === undefined ? by : texts(step.rightBy);
    for (const { name } of right.columns) {
      const qualified = right.name + "_" + name;
      const key = on.indexOf(name);
      if (key !== -1) this.aliases.set(qualified, by[key] ?? name);
      else if (this.present.has(name)) this.present.add(qualified);
      else {
        this.present.add(name);
        this.aliases.set(qualified, name);
      }
    }
  }
  private keep(kept: string[], made: string[] = []): void {
    this.present.clear();
    for (const name of [...kept, ...made]) this.present.add(name);
    for (const [alias, name] of this.aliases) if (!kept.includes(name)) this.aliases.delete(alias);
  }
}

export function qualifyColumns(
  list: JsonValue[],
  tables: Result[],
): { list: JsonValue[]; chosen: ReadonlySet<string> } {
  const names = new Names(tables);
  const steps = list.map((step) => {
    if (!object(step) || step.op === "totals") return step;
    const named = names.rewrite(step);
    names.after(named);
    return named;
  });
  return { list: steps, chosen: names.chosen };
}
