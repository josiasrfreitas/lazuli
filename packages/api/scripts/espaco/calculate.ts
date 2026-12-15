import { composition, Refusal, table, transform } from "./closed.js";
import { Workspace, withinLimits, type Table, type Outcome } from "./workspace.js";
export type Engine = "sql" | "steps";
export class Conversation {
  private reads = new Map<string, Table>();
  private expires = Date.now() + 180000;
  readonly audit: { engine: Engine; structure: string; status: string }[] = [];
  constructor(readonly scope: string) {}
  close() {
    this.reads.clear();
    this.expires = 0;
  }
  private allowed(scope: string) {
    if (scope !== this.scope || Date.now() >= this.expires) {
      this.close();
      return false;
    }
    return true;
  }
  keep(scope: string, data: Table, truncated = false) {
    if (!this.allowed(scope) || this.reads.size >= 12 || truncated || !withinLimits([data]))
      throw new Error("Leitura indisponível");
    const name = "r" + (this.reads.size + 1);
    this.reads.set(name, structuredClone({ ...data, name }));
    return name;
  }
  async calculate(
    scope: string,
    engine: Engine,
    ids: string[],
    expression: string,
  ): Promise<Outcome> {
    if (
      !this.allowed(scope) ||
      this.audit.length >= 12 ||
      ids.length > 2 ||
      expression.length > 3000
    )
      return { status: "limit" };
    const inputs = ids.map((id) => this.reads.get(id)).filter((data): data is Table => !!data);
    if (inputs.length !== ids.length || new Set(ids).size !== ids.length || !withinLimits(inputs))
      return { status: "denied" };
    let structure = "";
    let result: Outcome = { status: "invalid" };
    try {
      if (engine === "sql") {
        const workspace = new Workspace(inputs, scope);
        result = await workspace.query(expression, scope);
        structure = workspace.audit[0]?.structure ?? "";
      } else {
        const step = composition.parse(JSON.parse(expression));
        if (
          step.source !== ids[0] ||
          step.join !== ids[1] ||
          (step.compute?.op === "share" && step.compute.total)
        )
          return { status: "invalid" };
        structure = [
          step.join && "join",
          step.filter?.test,
          step.compute?.op,
          step.order?.direction,
          step.select && "select",
        ]
          .filter(Boolean)
          .join(" ");
        const data = transform(table(inputs[0]!), {
          ...step,
          ...(inputs[1] ? { right: table(inputs[1]) } : {}),
        });
        const columns = [...data.axes, ...data.fields].map((c) => c.name);
        const output = {
          status: "ok" as const,
          rows: [] as Table["rows"],
          columns,
          truncated: false,
        };
        let bytes = Buffer.byteLength(JSON.stringify(output));
        for (const { values } of data.entries) {
          bytes += Buffer.byteLength(JSON.stringify(values)) + 1;
          if (output.rows.length >= 100 || bytes > 12000) {
            output.truncated = true;
            break;
          }
          output.rows.push(values);
        }
        result = output;
      }
    } catch (error) {
      result = { status: error instanceof Refusal ? "denied" : "invalid" };
    } finally {
      this.audit.push({ engine, structure, status: result.status });
    }
    return this.allowed(scope) ? result : { status: "denied" };
  }
}
