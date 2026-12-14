import type { JsonValue } from "@lazuli/api";
import type { StaffRole } from "@lazuli/auth/roles";
import { z } from "@lazuli/validators";

import { cardMeta, canSeeCard } from "../../analytics/card-catalog";
import type { PendingGroupId } from "../../admin-home/home-pending-rows";
import type { Block } from "../../catalog-blocks/spec";

/*
 * What a person shapes on their Início (issue #365), as one small serializable value:
 *
 * - `pins`: the charts on the page, in order, each `normal` or `wide`. A pin is a view of the
 *   Analytics registry (by id) or an answer fixed from the chat (its reads and blocks, re-run with
 *   the person's own session each time the page opens: a pin never stores rows).
 * - `pendingOrder` / `pendingCollapsed`: Pendências groups the person brought to the top, in order,
 *   and groups folded away; the rest follow by urgency.
 * - `hiddenSuggestions`: starting questions the person dismissed.
 * - `semester`: the semester the pinned charts follow; null is the current one.
 *
 * Nobody starts empty: until a person changes something, the page uses `defaultPreferences(role)`.
 * The functions here are pure; `preferences-store.ts` keeps the value.
 */

export const PIN_SIZES = ["normal", "wide"] as const;
export type PinSize = (typeof PIN_SIZES)[number];

/** A read of a pinned answer: the catalog item and the input the chat used. */
export type PinnedRead = { id: string; key: string; input: Record<string, JsonValue> };

export type Pin =
  | { id: string; kind: "view"; view: string; size: PinSize }
  | {
      id: string;
      kind: "answer";
      title: string;
      reads: PinnedRead[];
      blocks: Block[];
      size: PinSize;
    };

export type HomePreferences = {
  version: 1;
  pins: Pin[];
  pendingOrder: PendingGroupId[];
  pendingCollapsed: PendingGroupId[];
  hiddenSuggestions: string[];
  semester: string | null;
};

/** At most this many pins: a home, not a dashboard of everything. */
export const MAX_PINS = 8;

export const INDICATORS = "pedagogico.indicadores";

export const DEMAND = "pedagogico.espera";

export const COMPOSITION = "pedagogico.composicao";

type ViewPinDefault = { view: string; size: PinSize };

/**
 * Default pins per role. Each is composed for what the role may read, so no default is ever
 * refused: Coordenação sees pedagogy and the one receivables view it may read (oldest overdue
 * installments, `contracts-receivables`), never revenue totals; Secretaria sees pedagogy only.
 * A default the listing does not offer is skipped at render, so a stricter server still wins.
 */
const DEFAULT_PINS: Readonly<
  Record<"full" | "coordination" | "office", readonly ViewPinDefault[]>
> = {
  full: [
    { view: INDICATORS, size: "wide" },
    { view: "financeiro.posicao", size: "wide" },
    { view: COMPOSITION, size: "normal" },
    { view: DEMAND, size: "normal" },
  ],
  coordination: [
    { view: INDICATORS, size: "wide" },
    { view: DEMAND, size: "normal" },
    { view: COMPOSITION, size: "normal" },
    { view: "financeiro.parcelas", size: "wide" },
  ],
  office: [
    { view: INDICATORS, size: "wide" },
    { view: DEMAND, size: "normal" },
    { view: COMPOSITION, size: "normal" },
    { view: "pedagogico.permanencia", size: "wide" },
  ],
};

export function profileOf(role: StaffRole): "full" | "coordination" | "office" {
  if (role === "COORDINATOR") return "coordination";
  if (role === "SECRETARY" || role === "TEACHER") return "office";
  return "full";
}

export function viewPinId(view: string): string {
  return `view:${view}`;
}

export function defaultPreferences(role: StaffRole): HomePreferences {
  return {
    version: 1,
    pins: DEFAULT_PINS[profileOf(role)].map(({ view, size }) => ({
      id: viewPinId(view),
      kind: "view",
      view,
      size,
    })),
    pendingOrder: [],
    pendingCollapsed: [],
    hiddenSuggestions: [],
    semester: null,
  };
}

export function hasPin(preferences: HomePreferences, id: string): boolean {
  return preferences.pins.some((pin) => pin.id === id);
}

/** Adds a pin at the end; a pin already there, or one past the limit, changes nothing. */
export function addPin(preferences: HomePreferences, pin: Pin): HomePreferences {
  if (hasPin(preferences, pin.id) || preferences.pins.length >= MAX_PINS) return preferences;
  return { ...preferences, pins: [...preferences.pins, pin] };
}

export function removePin(preferences: HomePreferences, id: string): HomePreferences {
  return { ...preferences, pins: preferences.pins.filter((pin) => pin.id !== id) };
}

function moveItem<T>(items: readonly T[], { from, to }: { from: number; to: number }): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to)
    return [...items];
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

/** Moves a pin by `delta` places (−1 earlier, +1 later); at an end it stays. */
export function movePin(
  preferences: HomePreferences,
  { id, delta }: { id: string; delta: number },
): HomePreferences {
  const from = preferences.pins.findIndex((pin) => pin.id === id);
  return { ...preferences, pins: moveItem(preferences.pins, { from, to: from + delta }) };
}

export function resizePin(
  preferences: HomePreferences,
  { id, size }: { id: string; size: PinSize },
): HomePreferences {
  return {
    ...preferences,
    pins: preferences.pins.map((pin) => (pin.id === id ? { ...pin, size } : pin)),
  };
}

/**
 * The Pendências groups in display order: those the person brought up, in their order, then the
 * rest by urgency (critical, attention, calm), then the catalog's fixed order. Collapsed groups go
 * last, so the top of the list is always what the person wants to see first.
 */
export function orderGroups<T extends { id: PendingGroupId; urgency: number }>(
  groups: readonly T[],
  preferences: Pick<HomePreferences, "pendingOrder" | "pendingCollapsed">,
): T[] {
  const chosen = (id: PendingGroupId): number => {
    const index = preferences.pendingOrder.indexOf(id);
    return index === -1 ? Number.POSITIVE_INFINITY : index;
  };
  const collapsed = (id: PendingGroupId): number =>
    Number(preferences.pendingCollapsed.includes(id));
  return groups
    .map((group, index) => ({ group, index }))
    .toSorted(
      (left, right) =>
        collapsed(left.group.id) - collapsed(right.group.id) ||
        chosen(left.group.id) - chosen(right.group.id) ||
        left.group.urgency - right.group.urgency ||
        left.index - right.index,
    )
    .map(({ group }) => group);
}

/** Moves a group within the order the person sees (`shown`), recording that order. */
export function moveGroup(
  preferences: HomePreferences,
  { shown, id, delta }: { shown: readonly PendingGroupId[]; id: PendingGroupId; delta: number },
): HomePreferences {
  const from = shown.indexOf(id);
  return { ...preferences, pendingOrder: moveItem(shown, { from, to: from + delta }) };
}

export function toggleCollapsed(preferences: HomePreferences, id: PendingGroupId): HomePreferences {
  const collapsed = preferences.pendingCollapsed.includes(id);
  return {
    ...preferences,
    pendingCollapsed: collapsed
      ? preferences.pendingCollapsed.filter((candidate) => candidate !== id)
      : [...preferences.pendingCollapsed, id],
  };
}

export function toggleSuggestion(preferences: HomePreferences, item: string): HomePreferences {
  const hidden = preferences.hiddenSuggestions.includes(item);
  return {
    ...preferences,
    hiddenSuggestions: hidden
      ? preferences.hiddenSuggestions.filter((candidate) => candidate !== item)
      : [...preferences.hiddenSuggestions, item],
  };
}

export function setSemester(
  preferences: HomePreferences,
  semester: string | null,
): HomePreferences {
  return { ...preferences, semester };
}

const MAX_TEXT = 200;
const MAX_PIN_READS = 4;
const MAX_PIN_BLOCKS = 6;
/** Generous bounds for stored lists, so a tampered value cannot grow without limit. */
const MAX_STORED_LIST = 40;
const text = z.string().min(1).max(MAX_TEXT);
const size = z.enum(PIN_SIZES);
const pinSchema = z.discriminatedUnion("kind", [
  z.object({ id: text, kind: z.literal("view"), view: text, size }),
  z.object({
    id: text,
    kind: z.literal("answer"),
    title: z.string().max(MAX_TEXT),
    reads: z
      .array(z.object({ id: text, key: text, input: z.record(z.unknown()) }))
      .min(1)
      .max(MAX_PIN_READS),
    // Blocks are checked again when rendered: a block naming an unknown result shows a refusal.
    blocks: z
      .array(z.custom<Block>((value) => typeof value === "object" && value !== null))
      .max(MAX_PIN_BLOCKS),
    size,
  }),
]);
const preferencesSchema = z.object({
  version: z.literal(1),
  pins: z.array(pinSchema).max(MAX_PINS),
  pendingOrder: z.array(text).max(MAX_STORED_LIST),
  pendingCollapsed: z.array(text).max(MAX_STORED_LIST),
  hiddenSuggestions: z.array(text).max(MAX_STORED_LIST),
  semester: z.string().max(MAX_STORED_LIST).nullable(),
});

/** Retired or unavailable cards must not occupy slots or affect visible ordering. */
export function normalizePins(preferences: HomePreferences, role?: StaffRole): HomePreferences {
  return {
    ...preferences,
    pins: preferences.pins.filter((pin) => {
      if (pin.kind === "answer") return true;
      const card = cardMeta(pin.view);
      return card !== undefined && (!role || canSeeCard(role, card));
    }),
  };
}

export function parsePreferences(raw: string | null, role?: StaffRole): HomePreferences | null {
  if (raw === null) return null;
  try {
    const parsed = preferencesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? normalizePins(parsed.data as HomePreferences, role) : null;
  } catch {
    return null;
  }
}
