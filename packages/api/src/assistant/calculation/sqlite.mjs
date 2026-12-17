// The worker has no app imports, provider credentials or connection to PostgreSQL.
// Its parent can kill this entire process, even when SQLite is busy in native code.
import { isMainThread, Worker, parentPort } from "node:worker_threads";
import { URL } from "node:url";
import { DatabaseSync } from "node:sqlite";

const heap = 33_554_432;
const maxRows = 30_000;
const maxBytes = 12_000_000;
const maxColumns = 256;
const maxCell = 4096;
if (isMainThread) {
  const worker = new Worker(new URL(import.meta.url), {
    resourceLimits: { maxOldGenerationSizeMb: 48, stackSizeMb: 2 },
  });
  process.on("message", (message) => worker.postMessage(message));
  worker.on("message", (value) => process.send(value));
  worker.on("error", () => process.exit(1));
  process.on("disconnect", () => process.exit(0));
} else {
  const db = new DatabaseSync(":memory:", {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
  });
  db.exec("PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF; PRAGMA hard_heap_limit=" + heap);
  if (db.prepare("PRAGMA hard_heap_limit").get().hard_heap_limit !== heap)
    throw new Error("Missing heap limit");
  parentPort.postMessage("ready");
  parentPort.on("message", ({ tables, sql }) => {
    try {
      db.exec("PRAGMA query_only=OFF; BEGIN");
      for (const table of tables) load(db, table);
      db.exec("COMMIT; PRAGMA query_only=ON");
    } catch {
      parentPort.postMessage({ status: "load" });
      return;
    }
    try {
      parentPort.postMessage(read(db, sql));
    } catch (error) {
      // Only echo identifiers in diagnostic templates, never SQL text or row values.
      const match =
        /^(no such column|no such table|ambiguous column name|no such function): ([a-zA-Z_][a-zA-Z0-9_.]{0,127})$/.exec(
          error.message,
        );
      const tips = {
        "no such column":
          "Coluna inexistente. Use uma das colunas da fonte ou renomeie a expressão antes de referenciá-la",
        "no such table": "Tabela inexistente. Confira os ids em FROM e JOIN",
        "ambiguous column name": "Coluna ambígua. Qualifique com o nome da tabela",
        "no such function": "Função ausente no SQLite. Troque a função",
      };
      const hint = match ? tips[match[1]] + ": " + match[2] : diagnostic(error.message);
      parentPort.postMessage({ status: "invalid", hint });
    }
  });
}
function diagnostic(message) {
  if (/same number of result columns/.test(message))
    return "Use o mesmo número de colunas em cada SELECT da união.";
  if (/misuse of (aggregate|window)/.test(message))
    return "Calcule a agregação ou janela em uma subconsulta antes de filtrar.";
  return;
}
function identifier(name) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_.]{0,127}$/u.test(name)) throw new Error("Invalid column");
  return '"' + name + '"';
}
function load(db, { name, columns, rows }) {
  if (columns.length === 0 && rows.length === 0) {
    db.exec("CREATE TABLE " + identifier(name) + " (_vazio INTEGER)");
    return;
  }
  const fields = columns.map(
    (column) =>
      identifier(column.name) +
      " " +
      {
        number: /_reais$/i.test(column.name) ? "REAL" : "NUMERIC",
        boolean: "INTEGER",
        text: "TEXT",
        date: "TEXT",
      }[column.type],
  );
  db.exec("CREATE TABLE " + identifier(name) + " (" + fields.join(",") + ")");
  const statement = db.prepare(
    "INSERT INTO " + identifier(name) + " VALUES (" + columns.map(() => "?").join(",") + ")",
  );
  for (const row of rows)
    statement.run(
      ...columns.map(({ name: key }) =>
        typeof row[key] === "boolean" ? Number(row[key]) : (row[key] ?? null),
      ),
    );
}
function read(db, sql) {
  // Multiplication has the same precedence as division. Promote only the
  // dividend, leaving integer counts intact outside division and literals untouched.
  sql = sql.replaceAll(/'(?:''|[^'])*'|\//g, (token) => (token === "/" ? " * 1.0 / " : token));
  // Match one weekday in a comma-separated class schedule, preserving quoted text.
  sql = sql.replaceAll(
    /'(?:''|[^'])*'|\b(dias_da_turma)\s*(=|<>|!=)\s*'(segunda|terça|quarta|quinta|sexta|sábado|domingo)'/giu,
    (text, ...captures) => {
      const [column, op, day] = captures;
      return column
        ? column + (op === "=" ? " LIKE " : " NOT LIKE ") + "'%" + day.toLowerCase() + "%'"
        : text;
    },
  );
  const statement = db.prepare("SELECT * FROM (" + sql + ") LIMIT " + (maxRows + 1));
  const columns = statement.columns().map((column) => column.name);
  if (
    columns.length > maxColumns ||
    columns.some((name) => !/^[a-zA-Z_][a-zA-Z0-9_.]{0,127}$/u.test(name))
  )
    return { status: "columns" };
  return collect(statement, columns);
}
function collect(statement, columns) {
  const result = { status: "ok", columns, rows: [], truncated: false };
  let bytes = Buffer.byteLength(JSON.stringify(result));
  for (const row of statement.iterate()) {
    bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
    if (result.rows.length >= maxRows || bytes > maxBytes) {
      result.truncated = true;
      break;
    }
    for (const value of Object.values(row)) {
      if (typeof value === "string" && value.length > maxCell) return { status: "columns" };
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
      )
        return { status: "invalid" };
    }
    result.rows.push(row);
  }
  return result;
}
