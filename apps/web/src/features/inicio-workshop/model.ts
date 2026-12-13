import type { StaffRole } from "@lazuli/auth/roles";

import { hasCapability, type Capability } from "~/lib/access";

/*
 * Workshop state (issue #365): which alternative, profile, surface and scenario the prototype shows.
 * Everything lives in the URL so each screen can be opened, shared and captured directly.
 * Disposable: deleted when the owner chooses a direction.
 */

export const ALTERNATIVES = ["a", "b", "c"] as const;
export type Alternative = (typeof ALTERNATIVES)[number];

/** The profiles the workshop simulates; each maps to the real role and its capabilities. */
export const PROFILES = ["admin", "coordenacao", "secretaria", "dev"] as const;
export type Profile = (typeof PROFILES)[number];

const PROFILE_ROLE: Record<Profile, StaffRole> = {
  admin: "ADMIN",
  coordenacao: "COORDINATOR",
  secretaria: "SECRETARY",
  dev: "SYSTEM_ADMIN",
};

export const SURFACES = ["chat", "fixo", "analytics", "menu"] as const;
export type Surface = (typeof SURFACES)[number];

export const CHAT_SCENARIOS = [
  "vazio",
  "respondendo",
  "resposta",
  "recusa",
  "sem-metrica",
  "invalida",
  "limite",
] as const;
export type ChatScenario = (typeof CHAT_SCENARIOS)[number];

/** States of the fixed views: real content or one of the three operational states. */
export const VIEW_STATES = ["pronto", "carregando", "vazio", "erro"] as const;
export type ViewState = (typeof VIEW_STATES)[number];

export const MODULES = ["pedagogico", "financeiro", "comercial"] as const;
export type Module = (typeof MODULES)[number];

export const PERIODS = ["ano", "semestre", "trimestre"] as const;
export type Period = (typeof PERIODS)[number];

export type WorkshopState = {
  alternative: Alternative;
  profile: Profile;
  surface: Surface;
  chat: ChatScenario;
  view: ViewState;
  module: Module;
  period: Period;
  pending: boolean;
  /** The Dev control bar; hidden for clean captures. */
  bar: boolean;
};

export const DEFAULT_STATE: WorkshopState = {
  alternative: "a",
  profile: "admin",
  surface: "chat",
  chat: "vazio",
  view: "pronto",
  module: "pedagogico",
  period: "ano",
  pending: false,
  bar: true,
};

/** The URL key of each state field, in Portuguese like the rest of the app's query strings. */
export const STATE_KEYS: Record<keyof WorkshopState, string> = {
  alternative: "alt",
  profile: "perfil",
  surface: "tela",
  chat: "cenario",
  view: "estado",
  module: "modulo",
  period: "periodo",
  pending: "pendencias",
  bar: "barra",
};

function pick<T extends string>(input: {
  options: readonly T[];
  value: string | null;
  fallback: T;
}): T {
  return input.options.find((option) => option === input.value) ?? input.fallback;
}

/** Reads the workshop state from the query string; unknown values fall back to the defaults. */
export function readState(params: URLSearchParams): WorkshopState {
  const get = (key: keyof WorkshopState): string | null => params.get(STATE_KEYS[key]);
  return {
    alternative: pick({ options: ALTERNATIVES, value: get("alternative"), fallback: "a" }),
    profile: pick({ options: PROFILES, value: get("profile"), fallback: "admin" }),
    surface: pick({ options: SURFACES, value: get("surface"), fallback: "chat" }),
    chat: pick({ options: CHAT_SCENARIOS, value: get("chat"), fallback: "vazio" }),
    view: pick({ options: VIEW_STATES, value: get("view"), fallback: "pronto" }),
    module: pick({ options: MODULES, value: get("module"), fallback: "pedagogico" }),
    period: pick({ options: PERIODS, value: get("period"), fallback: "ano" }),
    pending: get("pending") === "1",
    bar: get("bar") !== "0",
  };
}

function booleanParam(value: string | boolean): string {
  if (typeof value === "string") return value;
  return value ? "1" : "0";
}

/** The query string for a state, omitting fields at their default. */
export function stateQuery(state: WorkshopState): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(STATE_KEYS) as (keyof WorkshopState)[]) {
    const value = state[key];
    if (value === DEFAULT_STATE[key]) continue;
    params.set(STATE_KEYS[key], booleanParam(value));
  }
  const query = params.toString();
  return query.length > 0 ? `?${query}` : "";
}

const REVENUE_TOTALS: Capability = "revenue-totals";
const CONTRACTS_RECEIVABLES: Capability = "contracts-receivables";

/** The capability sets the fixtures ask for, named once. */
export const NEEDS_REVENUE: readonly Capability[] = [REVENUE_TOTALS];
export const NEEDS_CONTRACTS: readonly Capability[] = [CONTRACTS_RECEIVABLES];
export const NEEDS_FINANCE_PAIR: readonly Capability[] = [REVENUE_TOTALS, CONTRACTS_RECEIVABLES];

/** Whether the simulated profile holds every listed capability (the real capability map). */

export function profileCan(profile: Profile, requires: readonly Capability[]): boolean {
  return requires.every((capability) => hasCapability(PROFILE_ROLE[profile], capability));
}

/** Only Dev (SYSTEM_ADMIN) sees money and token counts of the chat's own usage. */
export function seesUsageCost(profile: Profile): boolean {
  return profile === "dev";
}

/** The Analytics modules a profile is offered: a module with no visible view is not offered. */
export function modulesFor(profile: Profile): Module[] {
  return MODULES.filter((module) => module !== "financeiro" || profileCan(profile, NEEDS_REVENUE));
}
