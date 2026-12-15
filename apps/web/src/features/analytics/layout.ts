import { z } from "@lazuli/validators";

import { CARD_SIZES, type AnalyticsCardMeta, type CardSize } from "./card-catalog";
import type { ModuleParams } from "./module-address";
import { isAnalyticsModule, type AnalyticsModule } from "./modules";

/*
 * What the Analytics page remembers per person, and the pure rules of its personalisation: the
 * order of a module's cards, which are hidden, and their size. Kept in this browser's local
 * storage (`use-preferences.ts`); the application has no per-person preference on the server yet.
 */

export type StoredLayout = {
  /** Card ids in the person's order; cards added later follow in the default order. */
  order: string[];
  hidden: string[];
  sizes: Record<string, CardSize>;
};

export type AnalyticsPreferences = {
  module: AnalyticsModule | null;
  layouts: Partial<Record<AnalyticsModule, StoredLayout>>;
  /** Each module's subject, semester and year when last left. */
  addresses: Partial<Record<AnalyticsModule, ModuleParams>>;
};

export const DEFAULT_PREFERENCES: AnalyticsPreferences = {
  module: null,
  layouts: {},
  addresses: {},
};

const MAX_IDS = 40;
const storedLayout = z.object({
  order: z.array(z.string().max(MAX_IDS)).max(MAX_IDS),
  hidden: z.array(z.string().max(MAX_IDS)).max(MAX_IDS),
  sizes: z.record(z.string(), z.enum(CARD_SIZES)),
});
const MAX_PARAM = 64;
const storedParam = z.string().max(MAX_PARAM).optional();
const storedAddress = z.object({
  secao: storedParam,
  periodo: storedParam,
  ano: storedParam,
  meses: storedParam,
});
const storedPreferences = z.object({
  module: z.string().nullish(),
  layouts: z.record(z.string(), z.unknown()).optional(),
  addresses: z.record(z.string(), z.unknown()).optional(),
});

/** The entries of a per-module record that name a module and pass `schema`; others are dropped. */
function perModule<Value>(
  record: z.infer<typeof storedPreferences>["layouts"],
  schema: z.ZodType<Value>,
): Partial<Record<AnalyticsModule, Value>> {
  const valid: Partial<Record<AnalyticsModule, Value>> = {};
  for (const [module, raw] of Object.entries(record ?? {})) {
    const parsed = schema.safeParse(raw);
    if (isAnalyticsModule(module) && parsed.success) valid[module] = parsed.data;
  }
  return valid;
}

/** Stored preferences, or the defaults when absent or malformed; unknown modules are dropped. */
export function parsePreferences(raw: string | null): AnalyticsPreferences {
  if (raw === null) return DEFAULT_PREFERENCES;
  try {
    const parsed = storedPreferences.safeParse(JSON.parse(raw));
    if (!parsed.success) return DEFAULT_PREFERENCES;
    const { module, layouts, addresses } = parsed.data;
    // A malformed entry of one module is dropped without losing the others.
    return {
      module: isAnalyticsModule(module) ? module : null,
      layouts: perModule(layouts, storedLayout),
      addresses: perModule(addresses, storedAddress),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/** The storage key of a person's preferences; nothing personal beyond the opaque user id. */
export function preferencesKey(personId: string): string {
  return `lazuli.analytics.v2:${personId}`;
}

export type PlacedCard = { card: AnalyticsCardMeta; size: CardSize; visible: boolean };

/**
 * The module's cards as the person arranged them: their order first (ids they no longer may see
 * are dropped), then any card they never arranged, in the default order with its default
 * visibility. A size the card no longer offers falls back to its default.
 */
export function placeCards(
  cards: readonly AnalyticsCardMeta[],
  stored?: StoredLayout,
): PlacedCard[] {
  const byId = new Map(cards.map((card) => [card.id as string, card]));
  const known = (stored?.order ?? []).filter((id) => byId.has(id));
  const ordered = [...new Set(known)].map((id) => byId.get(id)!);
  for (const card of cards) if (!ordered.includes(card)) ordered.push(card);
  return ordered.map((card) => {
    const arranged = stored?.order.includes(card.id) ?? false;
    const size = stored?.sizes[card.id];
    return {
      card,
      size: size !== undefined && card.sizes.includes(size) ? size : card.defaultSize,
      visible: arranged ? !stored!.hidden.includes(card.id) : card.defaultVisible,
    };
  });
}

/** The layout to store for a placement. */
export function storeLayout(placed: readonly PlacedCard[]): StoredLayout {
  return {
    order: placed.map((entry) => entry.card.id),
    hidden: placed.filter((entry) => !entry.visible).map((entry) => entry.card.id),
    sizes: Object.fromEntries(placed.map((entry) => [entry.card.id, entry.size])),
  };
}

/** Moves a card one place among the visible cards (`-1` earlier, `1` later). */
export function moveCard(
  placed: readonly PlacedCard[],
  { id, step }: { id: string; step: -1 | 1 },
): PlacedCard[] {
  const visible = placed.filter((entry) => entry.visible);
  const from = visible.findIndex((entry) => entry.card.id === id);
  const to = from + step;
  if (from === -1 || to < 0 || to >= visible.length) return [...placed];
  const swapped = [...visible];
  [swapped[from], swapped[to]] = [swapped[to]!, swapped[from]!];
  const hidden = placed.filter((entry) => !entry.visible);
  return [...swapped, ...hidden];
}

/** Shows or hides a card; either way it lands after the visible cards (shown last, hidden first). */
export function setVisible(
  placed: readonly PlacedCard[],
  { id, visible }: { id: string; visible: boolean },
): PlacedCard[] {
  const entry = placed.find((candidate) => candidate.card.id === id);
  if (!entry) return [...placed];
  const others = placed.filter((candidate) => candidate !== entry);
  const shown = others.filter((candidate) => candidate.visible);
  const hidden = others.filter((candidate) => !candidate.visible);
  return [...shown, { ...entry, visible }, ...hidden];
}

export function setSize(
  placed: readonly PlacedCard[],
  { id, size }: { id: string; size: CardSize },
): PlacedCard[] {
  return placed.map((entry) =>
    entry.card.id === id && entry.card.sizes.includes(size) ? { ...entry, size } : entry,
  );
}

/**
 * How many of the grid's two columns each visible card takes. A wide card takes both; a normal
 * card left alone on its row takes both too, so no row ends in an empty half.
 */
export function columnSpans(visible: readonly PlacedCard[]): Map<string, 1 | 2> {
  const spans = new Map<string, 1 | 2>();
  let open: string | null = null;
  for (const entry of visible) {
    if (entry.size === "wide") {
      if (open !== null) spans.set(open, 2);
      open = null;
      spans.set(entry.card.id, 2);
    } else if (open === null) {
      open = entry.card.id;
      spans.set(entry.card.id, 1);
    } else {
      spans.set(entry.card.id, 1);
      open = null;
    }
  }
  if (open !== null) spans.set(open, 2);
  return spans;
}
