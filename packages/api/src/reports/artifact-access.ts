import type { Prisma } from "@lazuli/db";
import { catalogExportSchema } from "../catalog/spec.js";
import { CATALOG_ITEMS } from "../catalog/registry.js";
import { inputSchema } from "../catalog/input.js";
import type { StaffRole } from "@lazuli/auth";
import {
  ADMINISTRATIVE_ROLES,
  CAPABILITIES,
  hasCapabilities,
  hasCapability,
  isAdministrativeRole,
  type Capability,
} from "@lazuli/auth/capabilities";
import { tableExportSchema, z } from "@lazuli/validators";
import type { ArtifactKind, TableExportRequest } from "@lazuli/validators";
import { selectsByFinance } from "../students/finance-pending.js";

/*
 * Which data classes each generated file carries. The API checks it when a file is requested
 * and read; the worker checks it again when it renders the file, because the requester's
 * profile may change in between. The worker imports this module as `@lazuli/api/artifact-access`.
 */

export type { Capability };
type ExportSource = TableExportRequest["source"];
type Listing = ExportSource["listing"];

/**
 * Classes a spreadsheet export carries, per listing. Exporting contract or receivable rows also
 * requires revenue-totals: whoever exports the rows can sum them. The student listing has no
 * class of its own; its finance column is left out for a profile without contracts-receivables.
 */
export const TABLE_EXPORT_CAPABILITIES: Readonly<Record<Listing, readonly Capability[]>> = {
  Alunos: [],
  Turmas: [],
  Leads: [],
  Estágios: [],
  Docentes: ["staff-records", "teacher-performance"],
  Professores: ["staff-records", "teacher-performance"],
  Contratos: ["contracts-receivables", "revenue-totals"],
  Recebíveis: ["contracts-receivables", "revenue-totals"],
  "Fluxo de caixa": ["revenue-totals"],
  "Contratos fechados": ["revenue-totals"],
};

/** Classes of every other artifact kind. A spreadsheet is decided by its listing. */
export const ARTIFACT_CAPABILITIES: Readonly<
  Record<Exclude<ArtifactKind, "TABLE_XLSX" | "CATALOG_XLSX">, readonly Capability[]>
> = {
  CONTRACT_PREVIEW_PDF: ["contracts-receivables"],
  CONTRACT_PREVIEW_DOCX: ["contracts-receivables"],
  STUDENT_STATEMENT_PDF: ["contracts-receivables"],
  SIGNED_ORDER_PDF: ["contracts-receivables"],
  OVERDUE_RECEIVABLES_CSV: ["contracts-receivables", "revenue-totals"],
  MONTHLY_ACCOUNTANT_CSV: ["contracts-receivables", "revenue-totals"],
  CLASS_ROSTER_PDF: [],
  ATTENDANCE_SUMMARY_PDF: [],
};

/**
 * Whether `role` may export `source`, and whether the student finance column goes in. Only an
 * administrative profile exports.
 */
export function tableExportAccess(
  role: StaffRole,
  source: ExportSource,
): { allowed: boolean; finance: boolean } {
  const finance = hasCapability(role, "contracts-receivables");
  const allowed =
    isAdministrativeRole(role) &&
    hasCapabilities(role, TABLE_EXPORT_CAPABILITIES[source.listing]) &&
    !(source.listing === "Alunos" && !finance && selectsByFinance(source.filters));
  return { allowed, finance };
}

/** Only the worker adds these classes when publishing a completed workbook. */
const storedExportSchema = tableExportSchema.extend({
  writtenCapabilities: z.array(z.enum(CAPABILITIES)),
});

/** Unmarked legacy files and unreadable metadata require every capability. */
export function storedTableExportAccess(role: StaffRole, exportRequest: unknown): boolean {
  const saved = storedExportSchema.safeParse(exportRequest);
  if (!saved.success) return isAdministrativeRole(role) && hasCapabilities(role, CAPABILITIES);
  return (
    tableExportAccess(role, saved.data.source).allowed &&
    hasCapabilities(role, saved.data.writtenCapabilities)
  );
}

/** Whether an administrative `role` holds the classes of an artifact kind other than a spreadsheet. */
export function artifactAccess(
  role: StaffRole,
  kind: Exclude<ArtifactKind, "TABLE_XLSX" | "CATALOG_XLSX">,
): boolean {
  return isAdministrativeRole(role) && hasCapabilities(role, ARTIFACT_CAPABILITIES[kind]);
}

/** The administrative profiles holding every class named, for a database filter on the requester. */
export function administrativeRolesHolding(capabilities: readonly Capability[]): StaffRole[] {
  return ADMINISTRATIVE_ROLES.filter((role) => hasCapabilities(role, capabilities));
}

const storedCatalog = catalogExportSchema.extend({
  writtenCapabilities: z.array(z.enum(CAPABILITIES)),
  systemOnly: z.boolean(),
});

export function storedArtifactAccess(
  role: StaffRole,
  { kind, exportRequest: request }: { kind: ArtifactKind; exportRequest: Prisma.JsonValue },
): boolean {
  if (kind === "TABLE_XLSX") return storedTableExportAccess(role, request);
  if (kind !== "CATALOG_XLSX") return artifactAccess(role, kind);
  if (!isAdministrativeRole(role)) return false;
  const saved = storedCatalog.safeParse(request);
  if (!saved.success) return hasCapabilities(role, CAPABILITIES);
  const { key, input, systemOnly, writtenCapabilities } = saved.data;
  const item = CATALOG_ITEMS.find((entry) => entry.key === key);
  if ((systemOnly || item?.provenance.kind === "new-pending") && role !== "SYSTEM_ADMIN")
    return false;
  if (!item || !inputSchema(item).safeParse(input ?? {}).success)
    return hasCapabilities(role, CAPABILITIES);
  return hasCapabilities(role, writtenCapabilities);
}
