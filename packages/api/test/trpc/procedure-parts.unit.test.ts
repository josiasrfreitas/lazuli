import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TRPCError } from "@trpc/server";

import { createCaller } from "@lazuli/api";
import type { Context, StaffUser } from "@lazuli/api";

/*
 * Procedures that every administrative profile reaches but that hold a part of a separated data
 * class (`capability-part` and `activity-scope` in `procedure-access.expected.ts`). Each case sends
 * a valid input: asking for the sensitive part must be refused before any read, and the rest of
 * the procedure must go on to the database. The parts that are withheld from a result, rather
 * than refused, need data and are covered by the integration tests of `students.list` and
 * `dashboard.home`.
 */

type Role = StaffUser["role"];
type Outcome = "FORBIDDEN" | "reached the database" | `unexpected ${string}`;

const databaseReached = new Error("The stand-in database was reached.");

/** Any property or call yields the same object, and awaiting it rejects with `databaseReached`. */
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

function staff(role: Role): StaffUser {
  return {
    id: "00000000-0000-0000-0000-0000000000b7",
    name: "Sonda de Partes",
    email: "partes@example.com",
    role,
    isEnabled: true,
  };
}

type Caller = ReturnType<typeof createCaller>;
/** What a procedure under test resolves to; the outcome only looks at whether it throws. */
type ProcedureResult = object | string | number | boolean | null | void;

async function outcome(
  role: Role,
  call: (caller: Caller) => Promise<ProcedureResult>,
): Promise<Outcome> {
  try {
    await call(createCaller({ db: unreachableDatabase, staffUser: staff(role) }));
    return "unexpected success";
  } catch (error) {
    if (!(error instanceof TRPCError)) return `unexpected ${String(error)}`;
    if (error.code === "FORBIDDEN") return "FORBIDDEN";
    if (error.code === "INTERNAL_SERVER_ERROR" && error.cause === databaseReached)
      return "reached the database";
    return `unexpected ${error.code}: ${error.message}`;
  }
}

const REFUSED = "FORBIDDEN";
const PASSED = "reached the database";
const ROLES = ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"] as const;
const PERIOD_ID = "00000000-0000-0000-0000-0000000000c1";
const TEACHER_ID = "00000000-0000-0000-0000-0000000000c2";
const STUDENT_ID = "00000000-0000-0000-0000-0000000000c3";

/** Expected outcome per administrative profile, written out by hand from the owner's table. */
type Expectation = Record<(typeof ROLES)[number], Outcome>;
const ONLY_FULL_ADMIN: Expectation = {
  SYSTEM_ADMIN: PASSED,
  ADMIN: PASSED,
  COORDINATOR: REFUSED,
  SECRETARY: REFUSED,
};
const CONTRACT_HOLDERS: Expectation = { ...ONLY_FULL_ADMIN, COORDINATOR: PASSED };
const EVERYONE: Expectation = { ...CONTRACT_HOLDERS, SECRETARY: PASSED };

const CASES: Array<{
  name: string;
  call: (caller: Caller) => Promise<ProcedureResult>;
  expected: Expectation;
}> = [
  {
    name: "students.list filtered by scholarship",
    call: (caller) => caller.students.list({ scholarship: ["regular"] }),
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "reports.requestTableExport filtered by scholarship",
    call: (caller) =>
      caller.reports.requestTableExport({
        source: { listing: "Alunos", filters: { scholarship: ["regular"] } },
        criteria: [],
      }),
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "students.list filtered by missing contracts",
    call: (caller) => caller.students.list({ pending: ["contract"] }),
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "reports.requestTableExport filtered by missing contracts",
    call: (caller) =>
      caller.reports.requestTableExport({
        source: { listing: "Alunos", filters: { pending: ["contract"] } },
        criteria: [],
      }),
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "students.list filtered by overdue receivables",
    call: (caller) => caller.students.list({ pending: ["overdue"] }),
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "students.list filtered by renewals and documents, any of them",
    call: (caller) => caller.students.list({ pending: ["documents", "renewals"] }),
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "students.list filtered by missing documents",
    call: (caller) => caller.students.list({ pending: ["documents"] }),
    expected: EVERYONE,
  },
  {
    name: "dashboard.pending for the renewals queue",
    call: (caller) => caller.dashboard.pending({ kind: "renewals" }),
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "dashboard.pending for the low score queue",
    call: (caller) => caller.dashboard.pending({ kind: "health" }),
    expected: EVERYONE,
  },
  {
    name: "dashboard.pedagogicalRetention grouped by teacher",
    call: (caller) => caller.dashboard.pedagogicalRetention({ group: "teacher" }),
    expected: ONLY_FULL_ADMIN,
  },
  {
    name: "dashboard.pedagogicalRetention filtered by one teacher",
    call: (caller) => caller.dashboard.pedagogicalRetention({ teacherIds: [TEACHER_ID] }),
    expected: ONLY_FULL_ADMIN,
  },
  {
    name: "dashboard.pedagogicalRetention for the whole school",
    call: (caller) => caller.dashboard.pedagogicalRetention({ group: "school" }),
    expected: EVERYONE,
  },
  {
    name: "dashboard.pedagogicalIndicators grouped by teacher",
    call: (caller) =>
      caller.dashboard.pedagogicalIndicators({ periodId: PERIOD_ID, group: "teacher" }),
    expected: ONLY_FULL_ADMIN,
  },
  {
    name: "dashboard.pedagogicalIndicators grouped by age",
    call: (caller) => caller.dashboard.pedagogicalIndicators({ periodId: PERIOD_ID, group: "age" }),
    expected: EVERYONE,
  },
  {
    name: "activity.list for the whole log",
    call: (caller) => caller.activity.list({}),
    expected: ONLY_FULL_ADMIN,
  },
  {
    name: "activity.list for one student's financial history",
    call: (caller) => caller.activity.list({ financialStudentId: STUDENT_ID, area: "FINANCIAL" }),
    // SECRETARY is refused before the input, by the contracts-receivables gate.
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "reports.requestTableExport of the contract rows",
    call: (caller) =>
      caller.reports.requestTableExport({
        source: { listing: "Contratos", filters: { page: 1, query: "" } },
        criteria: [],
      }),
    expected: ONLY_FULL_ADMIN,
  },
  {
    name: "reports.requestTableExport of the receivable rows",
    call: (caller) =>
      caller.reports.requestTableExport({
        source: { listing: "Recebíveis", filters: {} },
        criteria: [],
      }),
    expected: ONLY_FULL_ADMIN,
  },
  {
    name: "reports.requestTableExport of the teachers",
    call: (caller) =>
      caller.reports.requestTableExport({
        source: { listing: "Docentes", filters: {} },
        criteria: [],
      }),
    expected: ONLY_FULL_ADMIN,
  },
  {
    name: "reports.requestTableExport of the students filtered by overdue receivables",
    call: (caller) =>
      caller.reports.requestTableExport({
        source: { listing: "Alunos", filters: { pending: ["overdue"] } },
        criteria: [],
      }),
    expected: CONTRACT_HOLDERS,
  },
  {
    name: "reports.requestTableExport of the students",
    call: (caller) =>
      caller.reports.requestTableExport({
        source: { listing: "Alunos", filters: {} },
        criteria: [],
      }),
    expected: EVERYONE,
  },
];

void describe("procedures with a part of a separated data class", () => {
  for (const { name, call, expected } of CASES) {
    void it(name, async () => {
      const observed: Record<string, Outcome> = {};
      for (const role of ROLES) observed[role] = await outcome(role, call);

      assert.deepEqual(observed, expected);
    });
  }
});
