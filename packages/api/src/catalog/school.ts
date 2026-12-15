import { z } from "@lazuli/validators";
import { TRPCError } from "@trpc/server";
import type { Context } from "../trpc/context.js";
import { missingCapability } from "./run.js";
import { schoolQueries, schoolReads } from "./reads.js";
import type { Input, Output, Path, Source, SchoolTable } from "./school-table.js";
import { agenda, calendar, classes, directory, roster, seats } from "./school-classes.js";
import type { chatCatalog } from "./client.js";

type Read = Parameters<typeof chatCatalog>[1];
type Identity = Pick<Context, "staffUser" | "requestId" | "now">;
type Result =
  | { status: "ok"; tables: SchoolTable[]; truncated: boolean }
  | { status: "denied" | "invalid" | "error" };
type Caller = ReturnType<typeof schoolReads>;
const ROW_LIMIT = 5000;
const PAGE_LIMIT = 100;
const PAGE_SIZE = 100;
type Arguments = Record<string, unknown>;

function isPage(value: unknown): value is { rows: unknown[]; total: number; page: number } {
  return (
    !!value &&
    typeof value === "object" &&
    "page" in value &&
    typeof value.page === "number" &&
    "total" in value &&
    typeof value.total === "number" &&
    "rows" in value &&
    Array.isArray(value.rows)
  );
}

// Paginate only the procedure's root collection. Child tables come from the same snapshot.
function bind<K extends Path>(source: Source<K>) {
  const procedure = schoolQueries[source.path];
  const parser = procedure._def.inputs[0];
  const schema = parser instanceof z.ZodEffects ? parser.innerType() : parser;
  const fields: Record<string, unknown> = schema instanceof z.ZodObject ? schema.shape : {};
  const paginated = Object.hasOwn(fields, "page");
  const size =
    fields.pageSize instanceof z.ZodDefault ? fields.pageSize.removeDefault() : fields.pageSize;
  const pageSize =
    size instanceof z.ZodNumber ? Math.min(PAGE_SIZE, size.maxValue ?? PAGE_SIZE) : undefined;
  async function run(caller: Caller, input: Arguments): Promise<Result> {
    if (Object.keys(input).some((key) => !source.inputs.some((name) => name === key)))
      return { status: "invalid" };
    const tables = source.tables.map(({ name, columns }) => ({
      name,
      columns,
      rows: [] as SchoolTable["rows"],
    }));
    let truncated = false;

    let loaded = 0;
    for (let page = 1; page <= PAGE_LIMIT; page++) {
      const args = {
        ...input,
        ...(paginated ? { page } : {}),
        ...(pageSize ? { pageSize } : {}),
      };
      // tRPC owns parsing, including defaults, refinements and the procedure's access gate.
      const read = caller[source.path] as (values: Input<K>) => Promise<Output<K>>;
      const output = await read(args as Input<K>);
      for (const [index, table] of source.tables.entries()) {
        const rows = table.rows(output, args as Input<K>);
        const target = tables[index]!.rows;
        const rest = ROW_LIMIT - target.length;
        if (rows.length > rest) truncated = true;
        target.push(...rows.slice(0, rest));
      }
      if (!isPage(output)) break;
      loaded += output.rows.length;
      if (loaded >= output.total) break;
      if (
        !paginated ||
        output.rows.length === 0 ||
        output.page !== page ||
        page === PAGE_LIMIT ||
        loaded >= ROW_LIMIT
      ) {
        truncated = true;
        break;
      }
    }
    return { status: "ok", tables, truncated };
  }
  return { ...source, run };
}
const sources = [
  bind(classes),
  bind(seats),
  bind(roster),
  bind(directory),
  bind(agenda),
  bind(calendar),
];
function allowed(identity: Identity, source: (typeof sources)[number]): boolean {
  return (
    !!identity.staffUser?.isEnabled &&
    !missingCapability({ ...identity, client: "chat" }, source.requires ? [source.requires] : [])
  );
}
function metadata(identity: Identity) {
  return sources
    .filter((source) => allowed(identity, source))
    .flatMap(({ path, inputs, usualRows, tables }) =>
      tables.map(({ name, description, columns }) => ({
        name,
        description,
        columns,
        path,
        inputs,
        usualRows,
      })),
    );
}
export type SchoolReader = {
  tables: ReturnType<typeof metadata>;
  listing: () => string;
  load: (name: string, input?: Arguments) => Promise<Result>;
};
/** Server-only. Bind once per turn to the authenticated identity and store.readTool.
 * Never forward local rows to the provider. Mask person/reference columns before workspace use. */
export function schoolReader(identity: Identity, readTool: Read): SchoolReader {
  const tables = metadata(identity);
  const now = identity.now ?? new Date();
  return {
    tables,
    listing: () =>
      tables
        .map(
          ({ name, description, columns }) =>
            name + "(" + columns.map((c) => c.name + ":" + c.type).join(",") + ") " + description,
        )
        .join("\n"),
    async load(name, input = {}) {
      const source = sources.find((item) => item.tables.some((table) => table.name === name));
      if (!source) return { status: "invalid" };
      if (!allowed(identity, source)) return { status: "denied" };
      try {
        return await readTool(async (tx) => {
          await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
          // Some screen reads request a repeatable-read callback themselves. Keep it pinned here.
          const db = new Proxy(tx, {
            get(target, key): unknown {
              if (key === "$transaction")
                return (work: (client: typeof tx) => Promise<unknown>) => work(tx);
              return Reflect.get(target, key);
            },
          }) as Context["db"];
          return source.run(schoolReads({ ...identity, now, db }), input);
        });
      } catch (error) {
        if (error instanceof TRPCError) {
          if (error.code === "FORBIDDEN" || error.code === "UNAUTHORIZED")
            return { status: "denied" };
          if (error.code === "BAD_REQUEST" || error.code === "NOT_FOUND")
            return { status: "invalid" };
        }
        return { status: "error" };
      }
    },
  };
}
