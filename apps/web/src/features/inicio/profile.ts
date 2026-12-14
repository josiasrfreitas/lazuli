import copyPt from "../../i18n/pt";
import { hasCapability, ROLE_CAPABILITIES, type Capability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";
import type { ChatViewAsProfile } from "@lazuli/api";

import { MODULE_LABEL, type AnalyticsModule } from "../analytics/modules";

/*
 * Who the Início is drawn for (issue #365). The page has two states: with chat (the conversation
 * at the centre) and without chat (Analytics for the profile). The laboratory's profile preview
 * reuses the chat's "Ver como" values: the server honours them only for a SYSTEM_ADMIN and only to
 * narrow the chat (`packages/api/src/chat/access.ts`). Nothing here grants anything.
 */

/** The roles behind the chat's simulated profiles, as `PROFILE_ROLES` in the chat's access module. */
export const PREVIEW_ROLE: Readonly<Record<ChatViewAsProfile, StaffRole>> = {
  dev: "SYSTEM_ADMIN",
  admin: "ADMIN",
  "restricted-admin": "COORDINATOR",
  operations: "SECRETARY",
};

export const PREVIEW_PROFILES = Object.keys(PREVIEW_ROLE) as ChatViewAsProfile[];

export const PREVIEW_LABEL: Readonly<Record<ChatViewAsProfile, string>> = {
  dev: copyPt.inicioProfileDev,
  admin: copyPt.administration,
  "restricted-admin": copyPt.coordination,
  operations: copyPt.schoolOffice,
};

/**
 * The role the page is drawn for: the simulated one only for a real SYSTEM_ADMIN, the person's
 * own otherwise (a preview sent by anyone else is ignored, as the server ignores it).
 */
export function shownRole(role: StaffRole, preview: ChatViewAsProfile): StaffRole {
  return role === "SYSTEM_ADMIN" ? PREVIEW_ROLE[preview] : role;
}

function sameCapabilities(left: StaffRole, right: StaffRole): boolean {
  const own = new Set<Capability>(ROLE_CAPABILITIES[left] ?? []);
  const shown = new Set<Capability>(ROLE_CAPABILITIES[right] ?? []);
  return own.size === shown.size && [...own].every((capability) => shown.has(capability));
}

/**
 * Whether reads other than the chat (`dashboard.pendingWork`, `catalog.list`, `catalog.run`) show
 * what the shown role would see. The server does not apply the preview to them, so they are exact
 * only when the shown role holds the same capabilities as the person. Otherwise the page loads
 * nothing for them instead of hiding, on the client, data that was fetched.
 */
export function readsMatchShownRole(role: StaffRole, preview: ChatViewAsProfile): boolean {
  return sameCapabilities(role, shownRole(role, preview));
}

/**
 * Whether the person gets the chat. Today the server admits only SYSTEM_ADMIN to ask
 * (ADR 0031, "What the laboratory enforces today"), which `chat.status` reports as `systemAdmin`.
 * The preview may take the chat away (to see the page without it), never give it.
 */
export function hasChat({
  admitted,
  previewWithChat,
}: {
  admitted: boolean;
  previewWithChat: boolean;
}): boolean {
  return admitted && previewWithChat;
}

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
    module: "pedagogico",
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
    module: "pedagogico",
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
