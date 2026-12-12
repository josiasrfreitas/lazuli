/**
 * In-app guidance: short guided tours for the heaviest flows and discreet hints for
 * buried actions. Definitions live next to the feature they explain; this module only
 * holds the shared, framework-free rules (anchors, per-user memory, URL requests).
 */

/** The only attribute a tour uses to find its target. Never anchor to classes or text. */
export const GUIDE_ATTRIBUTE = "data-guide";

/** `?guia=<tour id>` starts that tour; `?guia=dicas` brings dismissed hints back. */
export const GUIDE_PARAM = "guia";
export const RESTORE_HINTS_REQUEST = "dicas";

export type TourStep = {
  /** Value of the `data-guide` attribute this step points at. Missing anchors are skipped. */
  anchor: string;
  title: string;
  body: string;
};

export type TourDefinition = {
  id: string;
  /** Completes "Como funciona: …" in the command palette. */
  title: string;
  /** One line shown under the palette entry. */
  summary: string;
  /** Page (path and optional query) where the tour's anchors live. */
  entry: string;
  keywords: readonly string[];
  steps: readonly TourStep[];
};

export type HintDefinition = {
  id: string;
  /** The visible, question-like affordance, e.g. "Precisa renegociar?". */
  label: string;
  title: string;
  body: string;
  /** Optional ordered clicks, rendered as a short numbered list. */
  steps?: readonly string[];
};

export type GuidanceMemory = {
  seenTours: readonly string[];
  dismissedHints: readonly string[];
};

export const EMPTY_GUIDANCE_MEMORY: GuidanceMemory = { seenTours: [], dismissedHints: [] };

export function guideAnchor(id: string): { "data-guide": string } {
  return { "data-guide": id };
}

export function guidanceStorageKey(userId: string): string {
  return `lazuli.guidance.v1:${userId}`;
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

function stringList(value: JsonValue | undefined): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === "string"))]
    : [];
}

/** Corrupt or foreign storage values degrade to "nothing seen", never to an error. */
export function parseGuidanceMemory(raw: string | null): GuidanceMemory {
  if (!raw) return EMPTY_GUIDANCE_MEMORY;
  try {
    const record = JSON.parse(raw) as JsonValue;
    if (!record || typeof record !== "object" || Array.isArray(record))
      return EMPTY_GUIDANCE_MEMORY;
    return {
      seenTours: stringList(record.seenTours),
      dismissedHints: stringList(record.dismissedHints),
    };
  } catch {
    return EMPTY_GUIDANCE_MEMORY;
  }
}

function withItem(list: readonly string[], id: string): readonly string[] {
  return list.includes(id) ? list : [...list, id];
}

export function markTourSeen(memory: GuidanceMemory, id: string): GuidanceMemory {
  const seenTours = withItem(memory.seenTours, id);
  return seenTours === memory.seenTours ? memory : { ...memory, seenTours };
}

export function dismissHint(memory: GuidanceMemory, id: string): GuidanceMemory {
  const dismissedHints = withItem(memory.dismissedHints, id);
  return dismissedHints === memory.dismissedHints ? memory : { ...memory, dismissedHints };
}

export function restoreHints(memory: GuidanceMemory): GuidanceMemory {
  return memory.dismissedHints.length === 0 ? memory : { ...memory, dismissedHints: [] };
}

/**
 * The next step, from `from` in `direction`, whose anchor is on screen. A tour started on
 * one stage of a flow therefore only explains what that stage shows.
 */
export function nearestPresentStep(
  steps: readonly TourStep[],
  input: { from: number; direction: 1 | -1; isPresent: (anchor: string) => boolean },
): number | null {
  for (let index = input.from; index >= 0 && index < steps.length; index += input.direction) {
    const step = steps[index];
    if (step && input.isPresent(step.anchor)) return index;
  }
  return null;
}

/** Position label among the steps that are currently reachable, e.g. "2 de 4". */
export function stepPosition(
  steps: readonly TourStep[],
  input: { index: number; isPresent: (anchor: string) => boolean },
): { current: number; total: number } {
  const { index, isPresent } = input;
  const present = steps.flatMap((step, position) => (isPresent(step.anchor) ? [position] : []));
  return { current: present.indexOf(index) + 1, total: present.length };
}

/** Adds the guide request to a URL, keeping its other query parameters. */
export function withGuideRequest(href: string, request: string): string {
  const [path = "", query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.set(GUIDE_PARAM, request);
  return `${path}?${params.toString()}`;
}

/** Removes a consumed guide request so a reload does not repeat it. */
export function withoutGuideRequest(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(GUIDE_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
