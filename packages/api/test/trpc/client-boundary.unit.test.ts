import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { appRouter, createCaller, createTRPCContext } from "@lazuli/api";
import type { Context } from "@lazuli/api";

import { catalogReadContext } from "../../src/catalog/read-context.js";
import {
  PROFILES,
  failureOutcome,
  identity,
  isRefusal,
  staff,
  unreachableDatabase,
  type Outcome,
} from "../support/catalog-probes.js";

/*
 * The client boundary in the base procedure (`trpc/init.ts`): only the web application reaches
 * the router, and the catalog's read context reaches queries only, as the same person narrowed to
 * its client. Every check runs over every procedure of `appRouter`, not a sample.
 */

type CallerNode = ((input?: undefined) => Promise<void>) & { [segment: string]: CallerNode };
type ProcedureDefinition = { _def: { type: string } };

/* At runtime `_def.procedures` is flat, keyed by the full dotted path. */
const flatProcedures: Record<string, ProcedureDefinition> = appRouter._def.procedures as never;
const procedures = Object.entries(flatProcedures).map(([procedurePath, procedure]) => ({
  path: procedurePath,
  type: procedure._def.type,
}));

function probe(context: Context, procedurePath: string): Promise<Outcome> {
  let node: CallerNode = createCaller(context) as never;
  for (const segment of procedurePath.split(".")) node = node[segment]!;
  return node().then(() => "returned" as const, failureOutcome);
}

function appContext(profile: (typeof PROFILES)[number]): Context {
  return { db: unreachableDatabase, staffUser: identity(profile) };
}

/** Procedures whose whole result is staff records, read from the reviewed access table. */
function staffRecordQueries(table: string): string[] {
  return table
    .split("\n")
    .map((line) => line.trim().split(/\s+/u))
    .filter((cells) => cells[1] === "query" && cells.at(-1) === "staff-records")
    .map((cells) => cells[0]!);
}

const SOURCE = path.resolve(import.meta.dirname, "../../src");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

void describe("client boundary over every procedure", () => {
  void it("refuses a chat or command-line context with FORBIDDEN on every procedure, for every identity", async () => {
    assert.ok(procedures.length > 300, "the router was not enumerated");
    const admitted: string[] = [];
    for (const client of ["chat", "cli"] as const)
      for (const profile of PROFILES)
        for (const procedure of procedures) {
          const outcome = await probe({ ...appContext(profile), client }, procedure.path);
          if (outcome !== "FORBIDDEN")
            admitted.push(`${client} ${profile} ${procedure.path}: ${outcome}`);
        }

    assert.deepEqual(admitted, []);
  });

  void it("refuses every mutation to the catalog's read context, even for SYSTEM_ADMIN through the app", async () => {
    const mutations = procedures.filter((procedure) => procedure.type === "mutation");
    assert.ok(mutations.length > 100, "no mutation was enumerated");
    const admitted: string[] = [];
    for (const client of ["app", "chat"] as const)
      for (const mutation of mutations) {
        const context = catalogReadContext(appContext("SYSTEM_ADMIN"), client);
        const outcome = await probe(context, mutation.path);
        if (outcome !== "FORBIDDEN") admitted.push(`${client} ${mutation.path}: ${outcome}`);
      }

    assert.deepEqual(admitted, []);
  });

  void it("never admits through the catalog's read context a query the person is refused through the app", async () => {
    const widened: string[] = [];
    const queries = procedures.filter((procedure) => procedure.type === "query");
    for (const profile of PROFILES)
      for (const query of queries) {
        const app = await probe(appContext(profile), query.path);
        const read = await probe(catalogReadContext(appContext(profile), "chat"), query.path);
        if (isRefusal(app) && !isRefusal(read)) widened.push(`${profile} ${query.path}: ${read}`);
      }

    assert.deepEqual(widened, []);
  });

  void it("refuses staff-record queries to the chat's read context, though the administrator holds them", async () => {
    const { PROCEDURE_ACCESS_TABLE } = await import("./procedure-access.expected.js");
    const queries = staffRecordQueries(PROCEDURE_ACCESS_TABLE);
    assert.ok(queries.length > 0, "no staff-record query in the table");
    const outcomes: string[] = [];
    for (const query of queries) {
      const app = await probe(appContext("ADMIN"), query);
      const chat = await probe(catalogReadContext(appContext("ADMIN"), "chat"), query);
      outcomes.push(`${query}: app ${isRefusal(app) ? "refused" : "admitted"}, chat ${chat}`);
    }

    assert.deepEqual(
      outcomes,
      queries.map((query) => `${query}: app admitted, chat FORBIDDEN`),
    );
  });

  void it("drops the catalog mark when a read context is copied", async () => {
    const marked = catalogReadContext(appContext("ADMIN"), "chat");

    assert.equal(await probe({ ...marked }, "dashboard.weeklyAttendance"), "FORBIDDEN");
    assert.equal(await probe(marked, "dashboard.weeklyAttendance"), "rejected the input");
  });

  void it("lets only the catalog and the base procedure import the read context", () => {
    const importers = sourceFiles(SOURCE)
      .filter((file) => readFileSync(file, "utf8").includes("read-context.js"))
      .map((file) => path.relative(SOURCE, file))
      .toSorted();

    assert.deepEqual(
      importers.filter((file) => !file.startsWith("catalog/")),
      ["trpc/init.ts"],
    );
  });
});

void describe("the request context's client", () => {
  const requestHeaders = new Headers({
    "x-lazuli-client": "chat",
    "x-client": "chat",
    client: "chat",
    cookie: "lazuli.client=chat; client=chat",
  });

  void it("defaults to the web application and ignores anything a request header says", async () => {
    const anonymous = await createTRPCContext({
      db: unreachableDatabase,
      session: null,
      headers: requestHeaders,
      requestId: "probe",
    });

    assert.equal(anonymous.client, "app");
  });

  void it("is the web application for a signed-in session, whatever the headers say", async () => {
    const person = staff("ADMIN");
    const database = {
      user: {
        findUnique: () =>
          Promise.resolve({
            ...person,
            deletedAt: null,
            employeeProfile: null,
            teacherProfile: null,
          }),
      },
    } as never;
    const context = await createTRPCContext({
      db: database,
      session: { user: { email: person.email } },
      headers: requestHeaders,
      requestId: "probe",
    });

    assert.equal(context.staffUser?.role, "ADMIN");
    assert.equal(context.client, "app");
  });
});
