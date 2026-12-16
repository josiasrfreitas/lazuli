import { fork, type ChildProcess } from "node:child_process";
import { performance } from "node:perf_hooks";
export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type Column = {
  name: string;
  type: "text" | "number" | "boolean" | "date";
  person?: string;
  description?: string;
  unit?: string;
};
export type Table = { name: string; columns: Column[]; rows: Row[] };
export type Result = { status: "ok"; columns: string[]; rows: Row[]; truncated: boolean };
export type Outcome =
  | Result
  | {
      status: "invalid" | "columns" | "denied" | "limit" | "timeout" | "load" | "partial";
      hint?: string;
    };
const maxBytes = 12_000_000;
const maxRows = 30000;
const maxSql = 10000;
const deadline = 1500;

const maxColumns = 256;
const denied =
  /^(?:sqlite_.*|pragma.*|attach|detach|vacuum|load_extension|readfile|writefile|fts|dbstat|recursive|insert|update|delete|drop|alter|create|replace|reindex|analyze|transaction|begin|commit|rollback|savepoint|release|end_transaction|randomblob|zeroblob|printf|format|json.*|eval|shell)$/iu;
const grammar = new Set(
  "select distinct from as on and or in group by order asc desc inner left outer join with case when then else end count sum min max avg lag over partition null nullif coalesce round abs cast real integer text is not between like where having limit offset union all except exists substr lower upper length trim ifnull date strftime rank dense_rank row_number true false".split(
    " ",
  ),
);
function plan(sql: string, catalog: Table[]): { structure: string } | null {
  if (sql.length > maxSql || !/^\s*(?:select|with)\b/iu.test(sql)) return null;
  sql = sql.replace(/"[a-zA-Z_][a-zA-Z0-9_.]*"/gu, (token) => token.slice(1, -1));
  const tokens =
    sql.match(/'(?:''|[^'])*'|[a-zA-Z_][a-zA-Z_0-9]*|\d+(?:\.\d+)?|<>|>=|<=|!=|\s+|./gu) ?? [];
  const known = new Set(
    catalog.flatMap((table) => [table.name, ...table.columns.map((column) => column.name)]),
  );
  const structure = [];
  let referencesResult = false;
  if (sql.includes("--") || sql.includes("/*")) return null;
  for (const token of tokens) {
    if (/^\s+$/u.test(token)) continue;
    if (/^'(?:''|[^'])*'$/u.test(token) || /^\d/u.test(token)) {
      structure.push("?");
      continue;
    }
    if (/^(?:[()+*/=<>.,%-]|<>|>=|<=|!=)$/u.test(token)) {
      structure.push(token);
      continue;
    }
    const word = token.toLowerCase();
    if (!/^[a-z_][a-z_0-9]*$/u.test(word) || denied.test(word)) return null;
    if (catalog.some((t) => t.name === word)) referencesResult = true;
    structure.push(grammar.has(word) || known.has(word) ? word : "_");
  }
  return referencesResult ? { structure: structure.join(" ") } : null;
}
function start(): ChildProcess {
  return fork(new URL("./sqlite.mjs", import.meta.url), [], {
    env: {},
    execArgv: ["--max-old-space-size=64", "--no-warnings"],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
}
type Audit = { structure: string; status: Outcome["status"]; ms: number; rows: number };
export class Workspace {
  private child: ChildProcess | undefined;
  private closed = false;
  readonly audit: Audit[] = [];
  constructor(
    private readonly inputs: Table[],
    readonly scope: string,
  ) {}
  close(): void {
    this.closed = true;
    this.child?.kill("SIGKILL");
    this.child = undefined;
  }
  async query(sql: string, scope: string): Promise<Outcome> {
    if (scope !== this.scope || this.closed) return { status: "denied" };
    this.closed = true;
    const begin = performance.now();
    const input = plan(sql, this.inputs);
    let result: Outcome = { status: "denied" };
    try {
      if (!withinLimits(this.inputs)) return { status: "limit" };
      if (input) result = await this.execute({ sql, tables: this.inputs });
    } finally {
      this.close();
      this.audit.push({
        structure: input?.structure ?? "",
        status: result.status,
        ms: Math.round(performance.now() - begin),
        rows: result.status === "ok" ? result.rows.length : 0,
      });
    }
    return result;
  }
  private execute(message: { sql: string; tables: Table[] }): Promise<Outcome> {
    this.child ??= start();
    const child = this.child;
    return new Promise((resolve) => {
      const finish = (reply: Outcome): void => {
        clearTimeout(timer);
        child.off("message", finish);
        child.off("error", failure);
        child.off("exit", failure);
        resolve(reply);
      };
      const failure = (): void => finish({ status: "load" });
      const timer = setTimeout(() => {
        finish({ status: "timeout" });
        this.close();
      }, deadline);
      child.once("message", finish);
      child.once("error", failure);
      child.once("exit", failure);
      child.send(message);
    });
  }
}
export function withinLimits(inputs: Table[]): boolean {
  return (
    inputs.length > 0 &&
    inputs.length <= 10 &&
    inputs.every((t) => t.columns.length <= maxColumns && t.rows.length <= maxRows) &&
    Buffer.byteLength(JSON.stringify(inputs)) <= maxBytes
  );
}
