import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TRPCError } from "@trpc/server";

import { hasCapability } from "@lazuli/auth/capabilities";

import { appRouter, createCaller } from "@lazuli/api";
import type { Context, StaffUser } from "@lazuli/api";

import {
  CAPABILITY_HOLDERS,
  DATA_CLASSES,
  HANDLER_RULES,
  PROCEDURE_ACCESS_TABLE,
} from "./procedure-access.expected.js";

/*
 * Characterizes who each procedure admits. Every procedure is called as every identity with no
 * input and a database that can never answer, so a call ends in one of four ways: refused by
 * authorization, rejected by input validation, stopped at the database, or returned. Only the
 * first is a refusal. This is sound because no procedure authorizes after parsing its input,
 * which the last test pins.
 */

const COLUMNS = ["ANON", "SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const;
type Column = (typeof COLUMNS)[number];
type StaffRole = StaffUser["role"];
type DataClass = keyof typeof DATA_CLASSES;

const ADMINISTRATIVE = ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"] as const;
const ROLES: readonly StaffRole[] = [...ADMINISTRATIVE, "TEACHER"];
/** Handler markers that say a classified procedure is not gated as a whole. */
const PART = "capability-part";
const OWN = "own-metrics";

const HEADER = ["procedure", "kind", ...COLUMNS, "handler", "data"];
const ADMITTED = "yes";
const REFUSED = "-";
const NO_HANDLER_RULE = "-";
const NO_DATA_CLASS = "-";
const UNCLASSIFIED_DATA = "?";
const UNAUTHORIZED = "UNAUTHORIZED";
const FORBIDDEN = "FORBIDDEN";

type Outcome =
  | "returned"
  | "rejected the input"
  | "reached the database"
  | typeof UNAUTHORIZED
  | typeof FORBIDDEN
  | `unexpected ${string}`;

type ExpectedRow = {
  kind: string;
  admits: Record<Column, boolean>;
  handlerRules: string[];
  dataClasses: string[];
};
type ObservedRow = { kind: string; outcomes: Record<Column, Outcome> };

function staff(role: StaffRole, roles: StaffRole[] = [role]): StaffUser {
  return {
    id: "00000000-0000-0000-0000-0000000000a5",
    name: "Sonda de Acesso",
    email: "sonda@example.com",
    role,
    roles,
    isEnabled: true,
  };
}

const IDENTITIES: Record<Column, StaffUser | null> = {
  ANON: null,
  SYSTEM_ADMIN: staff("SYSTEM_ADMIN"),
  ADMIN: staff("ADMIN"),
  COORDINATOR: staff("COORDINATOR"),
  SECRETARY: staff("SECRETARY"),
  TEACHER: staff("TEACHER"),
};

const databaseReached = new Error("The stand-in database was reached.");

/*
 * Stands in for Prisma. Any property or call yields the same object, and awaiting it rejects with
 * `databaseReached`, so no query can answer. Nothing rejects until it is awaited, so handlers that
 * start several reads at once leave no unhandled rejection behind.
 */
const unreachableDatabase: Context["db"] = new Proxy<Context["db"]>(
  function standIn(): void {} as never,
  {
    get: (_target, property) =>
      property === "then"
        ? (...handlers: Parameters<Promise<never>["then"]>) =>
            Promise.reject(databaseReached).then(...handlers)
        : unreachableDatabase,
    apply: () => unreachableDatabase,
  },
);

type CallerNode = ((input?: undefined) => Promise<void>) & { [segment: string]: CallerNode };

function procedureCall(staffUser: StaffUser | null, path: string): Promise<void> {
  let node: CallerNode = createCaller({ db: unreachableDatabase, staffUser }) as never;
  for (const segment of path.split(".")) node = node[segment]!;
  return node();
}

function failureOutcome(error: Error): Outcome {
  if (!(error instanceof TRPCError)) return `unexpected ${String(error)}`;
  if (error.code === UNAUTHORIZED || error.code === FORBIDDEN) return error.code;
  if (error.code === "BAD_REQUEST") return "rejected the input";
  if (error.code === "INTERNAL_SERVER_ERROR" && error.cause === databaseReached)
    return "reached the database";
  return `unexpected ${error.code}: ${error.message}`;
}

function probe(staffUser: StaffUser | null, path: string): Promise<Outcome> {
  return procedureCall(staffUser, path).then(() => "returned" as const, failureOutcome);
}

type Step = { _type?: string };
type ProcedureDefinition = { type: string; middlewares?: Step[] };

/*
 * At runtime `_def.procedures` is flat, keyed by the full dotted path, which is what makes a new
 * procedure show up here by itself. Its declared type is the nested router record instead.
 */
const flatProcedures: Record<string, { _def: ProcedureDefinition }> = appRouter._def
  .procedures as never;
const procedures = Object.entries(flatProcedures);

let observation: Promise<Map<string, ObservedRow>> | undefined;

/** Calls every procedure as every identity, once for the whole file. */
function observed(): Promise<Map<string, ObservedRow>> {
  observation ??= (async () => {
    const rows = new Map<string, ObservedRow>();
    for (const [path, procedure] of procedures) {
      const outcomes = {} as Record<Column, Outcome>;
      for (const column of COLUMNS) outcomes[column] = await probe(IDENTITIES[column], path);
      rows.set(path, { kind: procedure._def.type, outcomes });
    }
    return rows;
  })();
  return observation;
}

function isRefusal(outcome: Outcome): boolean {
  return outcome === UNAUTHORIZED || outcome === FORBIDDEN;
}

function expected(): Map<string, ExpectedRow> {
  const lines = PROCEDURE_ACCESS_TABLE.split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  assert.deepEqual(lines[0]?.split(/\s+/u), HEADER, "The table header changed.");

  const rows = new Map<string, ExpectedRow>();
  for (const line of lines.slice(1)) {
    const cells = line.split(/\s+/u);
    const [path, kind, ...rest] = cells;
    const data = rest.at(-1);
    const handler = rest.at(-2);
    const marks = rest.slice(0, -2);
    assert.ok(
      path !== undefined &&
        kind !== undefined &&
        handler !== undefined &&
        data !== undefined &&
        cells.length === HEADER.length &&
        marks.every((mark) => mark === ADMITTED || mark === REFUSED),
      `Malformed table row: ${line}`,
    );
    assert.ok(!rows.has(path), `Duplicate table row: ${path}`);
    const admits = Object.fromEntries(
      COLUMNS.map((column, index) => [column, marks[index] === ADMITTED]),
    ) as Record<Column, boolean>;
    rows.set(path, {
      kind,
      admits,
      handlerRules: handler === NO_HANDLER_RULE ? [] : handler.split(","),
      dataClasses: data === NO_DATA_CLASS ? [] : data.split(","),
    });
  }
  return rows;
}

/** An observed row in the table's own format, to paste into it and then classify its data. */
function tableRow(path: string, row: ObservedRow): string {
  const marks = COLUMNS.map((column) => (isRefusal(row.outcomes[column]) ? REFUSED : ADMITTED));
  return [path, row.kind, ...marks, NO_HANDLER_RULE, UNCLASSIFIED_DATA].join("  ");
}

/** Where a procedure's calls disagree with its table row; empty when they agree. */
function rowDifferences(
  path: string,
  { row, call }: { row: ExpectedRow; call: ObservedRow },
): string[] {
  const kind =
    call.kind === row.kind ? [] : [`${path}: table says ${row.kind}, router has ${call.kind}`];
  const cells = COLUMNS.flatMap((column) => {
    const outcome = call.outcomes[column];
    const unexpected = outcome.startsWith("unexpected");
    const admitted = !isRefusal(outcome) && !unexpected;
    return admitted === row.admits[column] && !unexpected
      ? []
      : [
          `${path} as ${column}: table says ${row.admits[column] ? "admitted" : "refused"}, call ${outcome}`,
        ];
  });
  return [...kind, ...cells];
}

function holdsEvery(role: StaffRole, classes: string[]): boolean {
  return classes.every((name) =>
    (CAPABILITY_HOLDERS[name as DataClass] as readonly StaffRole[]).includes(role),
  );
}

function wholeGated(row: ExpectedRow): boolean {
  return (
    row.dataClasses.length > 0 &&
    !row.handlerRules.includes(PART) &&
    !row.handlerRules.includes(OWN)
  );
}

/** Where a whole-gated procedure admits a profile lacking a class, or refuses one holding all. */
function capabilityDifferences(
  path: string,
  { row, call }: { row: ExpectedRow; call: ObservedRow },
): string[] {
  return ADMINISTRATIVE.flatMap((role) => {
    const holds = holdsEvery(role, row.dataClasses);
    const outcome = call.outcomes[role];
    if (holds ? !isRefusal(outcome) : outcome === FORBIDDEN) return [];
    return [
      `${path} as ${role}: ${holds ? "holds" : "lacks"} ${row.dataClasses.join(",")}, call ${outcome}`,
    ];
  });
}

/** A classified row that is marked inconsistently with who it admits. */
function markerProblems(path: string, row: ExpectedRow): string[] {
  const part = row.handlerRules.includes(PART);
  const own = row.handlerRules.includes(OWN);
  const administrators = ADMINISTRATIVE.filter((role) => row.admits[role]);
  if (row.dataClasses.length === 0)
    return part || own ? [`${path}: marked without a data class`] : [];
  if (part && own) return [`${path}: both markers`];
  const problem = part ? partProblem(administrators) : own && ownProblem(row, administrators);
  return problem ? [`${path}: ${problem}`] : [];
}

function partProblem(administrators: StaffRole[]): string | false {
  return (
    administrators.length !== ADMINISTRATIVE.length &&
    `${PART} must admit every administrative profile`
  );
}

function ownProblem(row: ExpectedRow, administrators: StaffRole[]): string | false {
  return (
    (administrators.length > 0 || !row.admits.TEACHER) && `${OWN} is for teacher-only procedures`
  );
}

const ADMINISTRATOR_WHO_TEACHES: StaffRole[] = ["ADMIN", "TEACHER"];

/** Where holding a second role changes the outcome for the acting one; empty when it does not. */
async function secondRoleDifferences(path: string, row: ObservedRow): Promise<string[]> {
  const differences: string[] = [];
  for (const acting of ["TEACHER", "ADMIN"] as const) {
    const outcome = await probe(staff(acting, ADMINISTRATOR_WHO_TEACHES), path);
    if (outcome !== row.outcomes[acting])
      differences.push(
        `${path} acting as ${acting}: ${outcome}, but ${row.outcomes[acting]} with one role`,
      );
  }
  return differences;
}

/*
 * tRPC keeps a procedure's steps in order and tags its own parsers, so anything untagged after
 * the first parser, other than the final resolver, is a check the probes cannot see.
 */
function checksAfterInput(path: string, steps: Step[] | undefined): string[] {
  if (steps === undefined || steps.length === 0) return [`${path}: no steps found`];
  const firstParser = steps.findIndex((step) => step._type === "input");
  if (firstParser === -1) return [];
  const untagged = steps.slice(firstParser, -1).filter((step) => step._type === undefined);
  return untagged.length === 0 ? [] : [`${path}: ${untagged.length} step(s) after input parsing`];
}

void describe("appRouter procedure access", () => {
  void it("has a table row for every procedure and no row for a removed one", async () => {
    const actual = await observed();
    const table = expected();

    const unclassified = [...actual]
      .filter(([path]) => !table.has(path))
      .map(([path, row]) => tableRow(path, row));
    const removed = [...table.keys()].filter((path) => !actual.has(path));

    assert.deepEqual({ unclassified, removed }, { unclassified: [], removed: [] });
  });

  void it("admits and refuses every identity as the table says", async () => {
    const table = expected();
    const differences = [...(await observed())].flatMap(([path, call]) => {
      const row = table.get(path);
      // A procedure without a row is reported by the test above.
      return row === undefined ? [] : rowDifferences(path, { row, call });
    });

    assert.deepEqual(differences, []);
  });

  void it("refuses a missing identity with UNAUTHORIZED and a signed-in one with FORBIDDEN", async () => {
    const refusals = [...(await observed())].flatMap(([path, row]) =>
      COLUMNS.filter((column) => isRefusal(row.outcomes[column])).map((column) => ({
        path,
        column,
        code: row.outcomes[column],
      })),
    );
    const wrongCode = refusals
      .filter(({ column, code }) => code !== (column === "ANON" ? UNAUTHORIZED : FORBIDDEN))
      .map(({ path, column, code }) => `${path} as ${column}: ${code}`);

    assert.deepEqual(wrongCode, []);
    // Guards the check above against passing because nothing was refused at all.
    assert.equal(
      refusals.some(({ column }) => column === "ANON"),
      true,
    );
  });

  // `me` only requires a staff identity, so it is the one protected procedure without a role gate.
  void it("refuses a role outside the known profiles wherever a role is required", async () => {
    const stranger = staff("UNKNOWN" as StaffRole);
    const admitted: string[] = [];
    for (const [path, row] of await observed()) {
      if (!isRefusal(row.outcomes.ANON) || path === "me") continue;
      const outcome = await probe(stranger, path);
      if (outcome !== FORBIDDEN) admitted.push(`${path}: ${outcome}`);
    }

    assert.deepEqual(admitted, []);
  });

  void it("decides by the acting role alone when a member holds two roles", async () => {
    const differences: string[] = [];
    for (const [path, row] of await observed())
      differences.push(...(await secondRoleDifferences(path, row)));

    assert.deepEqual(differences, []);
  });

  void it("names only known handler rules, and uses every one of them", () => {
    const used = new Set([...expected().values()].flatMap((row) => row.handlerRules));

    assert.deepEqual([...used].toSorted(), Object.keys(HANDLER_RULES).toSorted());
  });

  void it("gives every procedure known data classes, and uses every class", () => {
    const known = Object.keys(DATA_CLASSES);
    const rows = [...expected()];
    const invalid = rows
      .filter(
        ([, row]) =>
          row.dataClasses.some((name) => !known.includes(name)) ||
          new Set(row.dataClasses).size !== row.dataClasses.length,
      )
      .map(([path, row]) => `${path}: ${row.dataClasses.join(",")}`);
    const used = new Set(rows.flatMap(([, row]) => row.dataClasses));

    assert.deepEqual(invalid, []);
    assert.deepEqual([...used].toSorted(), known.toSorted());
  });

  void it("holds each data class exactly as the owner decided", () => {
    const holders = Object.fromEntries(
      Object.keys(CAPABILITY_HOLDERS).map((name) => [
        name,
        ROLES.filter((role) => hasCapability(role, name as DataClass)),
      ]),
    );

    assert.deepEqual(holders, CAPABILITY_HOLDERS);
  });

  void it("refuses a whole-gated procedure to a profile lacking its class and admits one holding it", async () => {
    const table = expected();
    const gated = [...(await observed())].flatMap(([path, call]) => {
      const row = table.get(path);
      return row !== undefined && wholeGated(row) ? [{ path, row, call }] : [];
    });
    const differences = gated.flatMap(({ path, row, call }) =>
      capabilityDifferences(path, { row, call }),
    );

    assert.deepEqual(differences, []);
    // Personal notes are always filtered by subject within a mixed procedure.
    // notes.integration.test.ts exercises both outcomes with valid inputs.
    const personal = [...table.entries()].filter(([, row]) =>
      row.dataClasses.includes("personal-notes"),
    );
    assert.ok(
      personal.length > 0 &&
        personal.every(
          ([path, row]) => path.startsWith("notes.") && row.handlerRules.includes(PART),
        ),
    );
    assert.deepEqual(
      [...new Set(gated.flatMap(({ row }) => row.dataClasses))].toSorted(),
      Object.keys(DATA_CLASSES)
        .filter((name) => name !== "personal-notes")
        .toSorted(),
    );
  });

  void it("marks a classified procedure as whole, part or own, consistently with who it admits", () => {
    const problems = [...expected()].flatMap(([path, row]) => markerProblems(path, row));

    assert.deepEqual(problems, []);
  });

  // The probes send no valid input, so a check placed after input parsing would be invisible.
  void it("authorizes before parsing input in every procedure", () => {
    const afterInput = procedures.flatMap(([path, procedure]) =>
      checksAfterInput(path, procedure._def.middlewares),
    );

    assert.deepEqual(afterInput, []);
  });
});
