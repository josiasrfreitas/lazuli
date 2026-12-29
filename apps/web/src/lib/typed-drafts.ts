import { z } from "zod";

/** Anything a form holds, files included. */
export type TypedValue = object | string | number | boolean | null | undefined;
/** What was typed in a form, and what the person was seeing when they started. */
export type TypedDraft = {
  seen: TypedValue;
  value: Record<string, TypedValue>;
  /** Has personal data, and the school's computers are shared: it lives only as long as the tab. */
  inMemory?: true;
};
type Drafts = Map<string, TypedDraft>;

const PREFIX = "lazuli:typed:";
/** Whose they are. A draft with nobody written down belongs to nobody. */
const TYPIST = "lazuli:typist";
const valueSchema = z.custom<TypedValue>();
const storedSchema = z.record(
  z.string(),
  z.object({ seen: valueSchema.optional(), value: z.record(z.string(), valueSchema) }),
);
const owners = new Map<string, Drafts>();
type Form = { owner: string; key: string };
/** The forms on the screen now. A draft outlives its form, and is then nothing to be asked about. */
const openForms = new Set<Form>();

/** The browser may refuse to keep it; the page goes on with what is in memory. */
function storage<T>(use: (session: Storage) => T): T | null {
  try {
    return use(globalThis.sessionStorage);
  } catch {
    return null;
  }
}
function draftsOf(owner: string): Drafts {
  const known = owners.get(owner);
  if (known) return known;
  const text = storage((session) => session.getItem(PREFIX + owner));
  const stored = storage(() => storedSchema.safeParse(JSON.parse(text ?? "{}")).data);
  const drafts: Drafts = new Map(
    Object.entries(stored ?? {}).map(([key, { seen, value }]) => [key, { seen, value }]),
  );
  owners.set(owner, drafts);
  return drafts;
}

function warn(event: BeforeUnloadEvent): void {
  event.preventDefault();
}
/** A file cannot be written in the browser, so it goes even when the rest of what was typed stays. */
const holdsFile = (value: TypedValue): boolean =>
  value instanceof File ||
  (typeof value === "object" &&
    value !== null &&
    Object.values(value).some((part: TypedValue) => holdsFile(part)));
const isLostOnReload = (draft: TypedDraft | undefined): boolean =>
  draft !== undefined && (draft.inMemory === true || holdsFile(draft.value));
/** The browser asks first only when a form on the screen has what loading again would lose. */
function guard(): void {
  const loses = [...openForms].some(({ owner, key }) =>
    isLostOnReload(owners.get(owner)?.get(key)),
  );
  // Added twice it is still one.
  if (loses) globalThis.addEventListener("beforeunload", warn);
  else globalThis.removeEventListener("beforeunload", warn);
}
/** Called while a form is on the screen; what comes back says that it left. */
export function openTyped(owner: string, key: string): () => void {
  const form = { owner, key };
  openForms.add(form);
  guard();
  return () => {
    openForms.delete(form);
    guard();
  };
}
function written(owner: string, drafts: Drafts): void {
  const stored = [...drafts].filter(([, { inMemory }]) => !inMemory);
  storage((session) => {
    if (stored.length === 0) session.removeItem(PREFIX + owner);
    else session.setItem(PREFIX + owner, JSON.stringify(Object.fromEntries(stored)));
  });
  guard();
}

export function typedDraft(owner: string, key: string): TypedDraft | null {
  return draftsOf(owner).get(key) ?? null;
}
/** The last one kept with this beginning of key. */
export function lastTyped(owner: string, prefix: string): TypedDraft | null {
  const known = [...draftsOf(owner)].findLast(([key]) => key.startsWith(prefix));
  return known?.[1] ?? null;
}
export function keepTyped({ owner, key }: Form, draft: TypedDraft): void {
  const drafts = draftsOf(owner);
  drafts.delete(key);
  drafts.set(key, draft);
  written(owner, drafts);
}
export function forgetTyped(owner: string, key: string): void {
  const drafts = draftsOf(owner);
  if (drafts.delete(key)) written(owner, drafts);
}
/** Of every record, when the person signs out. */
export function clearTypedDrafts(): void {
  owners.clear();
  guard();
  storage((session) => {
    for (const key of Object.keys(session)) if (key.startsWith(PREFIX)) session.removeItem(key);
  });
}
/** Called before anything reads a draft: what somebody else typed in this tab is erased. */
export function claimTypedDrafts(personId: string): void {
  // The server renders the same page and keeps nobody's draft.
  if (globalThis.window === undefined) return;
  if (storage((session) => session.getItem(TYPIST)) === personId) return;
  clearTypedDrafts();
  storage((session) => session.setItem(TYPIST, personId));
}
