import type { ChatViewAsProfile } from "@lazuli/api";
import type { StaffRole } from "@lazuli/auth/roles";

import { ALTERNATIVES, type Alternative } from "./compositions";
import type { ScenarioKind } from "./scenario-pending";

/*
 * The laboratory's state, kept in the URL so a capture can be reproduced: which composition, the
 * profile it is drawn for, with or without chat, an empty conversation or one with answers, and
 * the scenario (the fixture data, or synthetic volume, or the sparse case).
 */

export const PROFILES = ["administracao", "coordenacao", "secretaria"] as const;
export type Profile = (typeof PROFILES)[number];
export const SCENARIOS = ["normal", "dense", "sparse"] as const;

export const PROFILE_ROLE: Record<Profile, StaffRole> = {
  administracao: "ADMIN",
  coordenacao: "COORDINATOR",
  secretaria: "SECRETARY",
};

export const PROFILE_VIEW_AS: Record<Profile, ChatViewAsProfile> = {
  administracao: "admin",
  coordenacao: "restricted-admin",
  secretaria: "operations",
};

export type LabState = {
  alternative: Alternative;
  profile: Profile;
  chat: boolean;
  conversation: boolean;
  scenario: ScenarioKind;
  bar: boolean;
};

type Choice<T extends string> = { options: readonly T[]; fallback: T };

function pick<T extends string>(choice: Choice<T>, value: string | null): T {
  return choice.options.find((option) => option === value) ?? choice.fallback;
}

export function readLabState(params: URLSearchParams): LabState {
  return {
    alternative: pick({ options: ALTERNATIVES, fallback: "painel" }, params.get("alt")),
    profile: pick({ options: PROFILES, fallback: "secretaria" }, params.get("perfil")),
    chat: params.get("chat") === "1",
    conversation: params.get("conversa") === "1",
    scenario: pick({ options: SCENARIOS, fallback: "normal" }, params.get("cenario")),
    bar: params.get("barra") !== "0",
  };
}

export function labQuery(state: LabState): string {
  const params = new URLSearchParams({
    alt: state.alternative,
    perfil: state.profile,
    chat: state.chat ? "1" : "0",
    conversa: state.conversation ? "1" : "0",
    cenario: state.scenario,
  });
  if (!state.bar) params.set("barra", "0");
  return `?${params.toString()}`;
}

/** With chat and full data access the Início is decided (composition A): no alternative applies. */
export function decided(state: Pick<LabState, "chat" | "profile">): boolean {
  return state.chat && state.profile === "administracao";
}
