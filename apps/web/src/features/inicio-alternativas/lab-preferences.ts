import type { StaffRole } from "@lazuli/auth/roles";

import {
  defaultPreferences,
  INDICATORS,
  DEMAND,
  COMPOSITION,
  viewPinId,
  type HomePreferences,
  type Pin,
} from "../inicio/home/preferences";
import { localPreferencesStore, type HomePreferencesStore } from "../inicio/home/preferences-store";
import type { ScenarioKind } from "./scenario-pending";

/*
 * Preferences in the laboratory. The fixture scenario uses the real store (this browser's local
 * storage) under a key per previewed profile, so personalizing in the laboratory behaves as it will
 * on the page and never mixes with the person's own Início. The dense and sparse scenarios use an
 * in-memory store seeded with six pins or with none.
 */

export function memoryStore(
  seed: (personId: string) => HomePreferences | null,
): HomePreferencesStore {
  const values = new Map<string, HomePreferences | null>();
  const listeners = new Map<string, Set<() => void>>();
  const notify = (personId: string): void => {
    for (const listener of listeners.get(personId) ?? []) listener();
  };
  return {
    read: (personId) => (values.has(personId) ? (values.get(personId) ?? null) : seed(personId)),
    write: (personId, preferences) => {
      values.set(personId, preferences);
      notify(personId);
    },
    clear: (personId) => {
      values.set(personId, null);
      notify(personId);
    },
    subscribe: (personId, change) => {
      const set = listeners.get(personId) ?? new Set();
      set.add(change);
      listeners.set(personId, set);
      return () => set.delete(change);
    },
  };
}

function view(id: string, size: Pin["size"] = "normal"): Pin {
  return { id: viewPinId(id), kind: "view", view: id, size };
}

/** An answer fixed from the chat: 24 months of lessons and attendance (scenario data). */
export const DENSE_ANSWER_PIN: Pin = {
  id: "answer:cenario-a1",
  kind: "answer",
  title: "Aulas dadas e frequência por mês",
  reads: [{ id: "1", key: "frequencia_semanal", input: {} }],
  size: "wide",
  blocks: [
    {
      type: "stat",
      result: "1",
      label: "Aulas dadas no período",
      column: "aulas",
      aggregate: "sum",
    },
    {
      type: "chart",
      result: "1",
      category: "mes",
      series: [
        { column: "aulas", mark: "bar", label: "Aulas dadas" },
        { column: "frequencia_pct", mark: "line", axis: "right", label: "Frequência" },
      ],
    },
  ],
};

const DENSE_PINS: Readonly<Record<"full" | "coordination" | "office", readonly Pin[]>> = {
  full: [
    view(INDICATORS, "wide"),
    view("financeiro.posicao", "wide"),
    view(DEMAND, "wide"),
    view(COMPOSITION),
    view("financeiro.parcelas"),
    DENSE_ANSWER_PIN,
  ],
  coordination: [
    view(INDICATORS, "wide"),
    view(DEMAND, "wide"),
    view(COMPOSITION),
    view("financeiro.parcelas", "wide"),
    DENSE_ANSWER_PIN,
  ],
  office: [
    view(INDICATORS, "wide"),
    view(DEMAND, "wide"),
    view(COMPOSITION),
    view("pedagogico.permanencia"),
    DENSE_ANSWER_PIN,
  ],
};

function profileOf(role: StaffRole): keyof typeof DENSE_PINS {
  if (role === "COORDINATOR") return "coordination";
  return role === "SECRETARY" || role === "TEACHER" ? "office" : "full";
}

export function scenarioPreferences(kind: ScenarioKind, role: StaffRole): HomePreferences {
  const defaults = defaultPreferences();
  if (kind === "sparse") return { ...defaults, pins: [] };
  return { ...defaults, pins: [...DENSE_PINS[profileOf(role)]] };
}

const stores = new Map<string, HomePreferencesStore>();

/** The store and the key a laboratory view uses for its preferences. */
export function labStore(kind: ScenarioKind, role: StaffRole): HomePreferencesStore {
  if (kind === "normal") return localPreferencesStore;
  const id = `${kind}:${role}`;
  const existing = stores.get(id);
  if (existing) return existing;
  const created = memoryStore(() => scenarioPreferences(kind, role));
  stores.set(id, created);
  return created;
}

export function labPersonKey(personId: string, role: StaffRole): string {
  return `${personId}:laboratorio:${role}`;
}
