import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  administrativeRolesHolding,
  artifactAccess,
  storedTableExportAccess,
  tableExportAccess,
} from "@lazuli/api/artifact-access";
import type { StaffUser } from "@lazuli/api";
import type { TableExportRequest } from "@lazuli/validators";

type Role = StaffUser["role"];
type Source = TableExportRequest["source"];

const ROLES: readonly Role[] = ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"];

/** Who may export each listing, written out from the owner's decision of 13/12/2026. */
const EXPORTERS: Record<Source["listing"], Role[]> = {
  Alunos: ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"],
  Turmas: ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"],
  Leads: ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"],
  Estágios: ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"],
  Docentes: ["SYSTEM_ADMIN", "ADMIN"],
  Professores: ["SYSTEM_ADMIN", "ADMIN"],
  Contratos: ["SYSTEM_ADMIN", "ADMIN"],
  Recebíveis: ["SYSTEM_ADMIN", "ADMIN"],
  "Fluxo de caixa": ["SYSTEM_ADMIN", "ADMIN"],
  "Contratos fechados": ["SYSTEM_ADMIN", "ADMIN"],
};

function source(listing: Source["listing"], filters: object = {}): Source {
  return { listing, filters } as Source;
}

function exporters(of: Source): Role[] {
  return ROLES.filter((role) => tableExportAccess(role, of).allowed);
}

void describe("table export access", () => {
  void it("admits each listing only to the profiles holding its classes", () => {
    const observed = Object.fromEntries(
      Object.keys(EXPORTERS).map((listing) => [
        listing,
        exporters(source(listing as Source["listing"])),
      ]),
    );

    assert.deepEqual(observed, EXPORTERS);
  });

  void it("refuses a student export filtered by receivables to a profile without them", () => {
    assert.deepEqual(exporters(source("Alunos", { pending: ["documents", "overdue"] })), [
      "SYSTEM_ADMIN",
      "ADMIN",
      "COORDINATOR",
    ]);
  });

  void it("puts the student finance column only for a holder of contracts-receivables", () => {
    const finance = ROLES.filter((role) => tableExportAccess(role, source("Alunos")).finance);

    assert.deepEqual(finance, ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"]);
  });

  void it("judges a stored spreadsheet by its saved request, and an unreadable one as carrying every class", () => {
    const saved = { source: source("Turmas", { page: 1 }), criteria: [] };

    assert.deepEqual(
      ROLES.filter((role) => storedTableExportAccess(role, saved)),
      ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"],
    );
    assert.deepEqual(
      ROLES.filter((role) => storedTableExportAccess(role, { legacy: true })),
      ["SYSTEM_ADMIN", "ADMIN"],
    );
  });
});

void describe("artifact access", () => {
  void it("reads each artifact kind by its classes, and SYSTEM_ADMIN reads what ADMIN reads", () => {
    const readers = (kind: Parameters<typeof artifactAccess>[1]): Role[] =>
      ROLES.filter((role) => artifactAccess(role, kind));

    assert.deepEqual(readers("STUDENT_STATEMENT_PDF"), ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"]);
    assert.deepEqual(readers("OVERDUE_RECEIVABLES_CSV"), ["SYSTEM_ADMIN", "ADMIN"]);
    assert.deepEqual(readers("ATTENDANCE_SUMMARY_PDF"), [
      "SYSTEM_ADMIN",
      "ADMIN",
      "COORDINATOR",
      "SECRETARY",
    ]);
  });

  void it("names the administrative profiles holding a class, for the worker's requester filter", () => {
    assert.deepEqual(administrativeRolesHolding(["contracts-receivables"]), [
      "SYSTEM_ADMIN",
      "ADMIN",
      "COORDINATOR",
    ]);
    assert.deepEqual(administrativeRolesHolding([]), [
      "SYSTEM_ADMIN",
      "ADMIN",
      "COORDINATOR",
      "SECRETARY",
    ]);
  });
});
