import copyPt from "../../i18n/pt";
import { hasCapability, type Capability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

import { MODULE_LABEL, type AnalyticsModule } from "../analytics/modules";

/* The questions the Início with chat starts from, by profile (issue #365). */

export type Suggestion = {
  item: string;
  question: string;
  module: AnalyticsModule;
  /** The data class the answer needs; `null` when every administrative profile may read it. */
  requires: Capability | null;
};

/** Starting questions, in display order. A financial one names the class its answer reads. */
export const SUGGESTIONS: readonly Suggestion[] = [
  {
    item: "indicadores_pedagogicos",
    question: copyPt.chatAttendance,
    module: "aula",
    requires: null,
  },
  {
    item: "receita_mensal",
    question: copyPt.chatRevenue,
    module: "financeiro",
    requires: "revenue-totals",
  },
  {
    item: "cobertura_indicadores",
    question: copyPt.inicioSuggestCoverage,
    module: "aula",
    requires: null,
  },
  {
    item: "parcelas_vencidas",
    question: copyPt.inicioSuggestOverdue,
    module: "financeiro",
    requires: "contracts-receivables",
  },
];

/** The suggestions a role may have answered: a profile without the class gets none of its kind. */
export function suggestionsFor(role: StaffRole): Suggestion[] {
  if (role === "TEACHER") return [];
  return SUGGESTIONS.filter(
    (suggestion) => suggestion.requires === null || hasCapability(role, suggestion.requires),
  );
}

export function moduleLabel(module: AnalyticsModule): string {
  return MODULE_LABEL[module];
}
