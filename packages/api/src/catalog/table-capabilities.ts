import type { Capability } from "@lazuli/auth/capabilities";
import type { TableExportRequest } from "@lazuli/validators";

type Listing = TableExportRequest["source"]["listing"];

const REVENUE_CLASSES = ["revenue-totals"] as const;
const RECEIVABLE_CLASSES = ["contracts-receivables", ...REVENUE_CLASSES] as const;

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
  Contratos: RECEIVABLE_CLASSES,
  Recebíveis: RECEIVABLE_CLASSES,
  "Fluxo de caixa": REVENUE_CLASSES,
  "Contratos fechados": REVENUE_CLASSES,
};
