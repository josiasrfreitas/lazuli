/**
 * Shared rule for "Descartar alterações": closing a form only asks for confirmation once the person
 * has typed real volume: two or more text fields, or one free text with several words. Everything
 * else closes at once: focus, masks, values the system fills, one word or one full name, amounts,
 * dates, switches, pills, selects and step changes.
 *
 * The rule follows keyboard edits in the DOM instead of each screen's own dirty flag, so every
 * dialog that renders `DiscardRegistrationDialog` obeys it without per-screen wiring.
 *
 * Only mounted fields count, unless the dialog carries `data-discard-scope` (see
 * `useDiscardScope`): a form with steps marks every step with the same scope, and text typed in a
 * step that left the screen keeps counting under the same limit.
 */

/** Characters that make an edit count as a word: letters (any script) and digits. */
const WORD_CHARACTER = /[\p{L}\p{N}]/gu;
const LETTER = /\p{L}/u;
/** A text field is filled from this many letters or digits changed. */
export const MEANINGFUL_TEXT_LENGTH = 3;
/** An entry without letters is filled once it is as long as a phone, document or CEP. */
export const MEANINGFUL_NUMBER_LENGTH = 7;
/** Two filled fields are work worth keeping; one, even a full name, is not. */
export const MEANINGFUL_FIELD_COUNT = 2;
/** A free text with this many words is worth keeping on its own. */
export const MEANINGFUL_WORD_COUNT = 5;

const DATE_OR_TIME = /^\d{1,2}(?:\/\d{0,2}(?:\/\d{0,4})?|:\d{0,2})$/;
const TEXT_INPUT_TYPES = new Set(["", "text", "email", "tel", "url"]);
const SURFACE_SELECTOR = '[data-slot="dialog-content"], [data-slot="sheet-content"]';

/** A full name or a street can have many words and is still one field. */
const SINGLE_VALUE_FIELD = /name|street/i;

/** One field before and after the person typed in it. `freeText` is prose: not a name, street or search. */
export type TextEdit = { before: string; after: string; freeText?: boolean };

function wordLength(value: string): number {
  return value.match(WORD_CHARACTER)?.length ?? 0;
}

function wordCount(value: string): number {
  return value.split(/\s+/u).filter((word) => wordLength(word) > 0).length;
}

/** What differs between two values, ignoring a shared prefix/suffix. */
function changedText({ before, after }: TextEdit): { removed: string; added: string } {
  let start = 0;
  const limit = Math.min(before.length, after.length);
  while (start < limit && before[start] === after[start]) start += 1;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore -= 1;
    endAfter -= 1;
  }
  return { removed: before.slice(start, endBefore), added: after.slice(start, endAfter) };
}

/** Counts the letters and digits that differ between two values. */
export function changedWordCharacters(before: string, after: string): number {
  const { removed, added } = changedText({ before, after });
  return Math.max(wordLength(removed), wordLength(added));
}

/** Whether one edit really filled (or emptied) a text field. Dates and times never do. */
export function isFilledField({ before, after }: TextEdit): boolean {
  const value = (after.trim() || before).trim();
  if (DATE_OR_TIME.test(value)) return false;
  const minimum = LETTER.test(value) ? MEANINGFUL_TEXT_LENGTH : MEANINGFUL_NUMBER_LENGTH;
  return changedWordCharacters(before, after) >= minimum;
}

function isSeveralWords(edit: TextEdit): boolean {
  if (!edit.freeText) return false;
  const { removed, added } = changedText(edit);
  return Math.max(wordCount(removed), wordCount(added)) >= MEANINGFUL_WORD_COUNT;
}

/** The whole rule: whether these edits are enough work to ask before discarding. */
export function isMeaningfulWork(edits: readonly TextEdit[]): boolean {
  return (
    edits.filter((edit) => isFilledField(edit)).length >= MEANINGFUL_FIELD_COUNT ||
    edits.some((edit) => isSeveralWords(edit))
  );
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
type TypedField = TextEdit & { element: Field };
/** Typed fields of one form, by field name so a step that returns finds its own record. */
type Draft = Map<string | Element, TypedField>;

const scopedDrafts = new Map<string, Draft>();
const surfaceDrafts = new WeakMap<Element, Draft>();
/** The last search field typed in: choosing one of its options turns the query into a choice. */
let searching: { draft: Draft; key: string | Element } | null = null;

function isTextField(element: EventTarget | null): element is Field {
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement) {
    // An amount is a single number, not text: a screen where it is the whole datum (a grade)
    // marks its own work as `significant`.
    if (Object.hasOwn(element.dataset, "currencyInput")) return false;
    if (element.getAttribute("inputmode") === "decimal") return false;
    return TEXT_INPUT_TYPES.has(element.type);
  }
  return element instanceof HTMLElement && element.isContentEditable;
}

function isFreeText(field: Field): boolean {
  if (!(field instanceof HTMLInputElement)) return true;
  return (
    field.getAttribute("role") !== "combobox" && !SINGLE_VALUE_FIELD.test(field.name || field.id)
  );
}

function fieldValue(field: Field): string {
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) return field.value;
  return field.textContent ?? "";
}

function wordContent(value: string): string {
  return (value.match(WORD_CHARACTER) ?? []).join("").toLocaleLowerCase("pt-BR");
}

function sameContent(left: string, right: string): boolean {
  return wordContent(left) === wordContent(right);
}

function draftOf(target: string | HTMLElement): Draft {
  const scope = typeof target === "string" ? target : target.dataset.discardScope;
  const found = scope ? scopedDrafts.get(scope) : surfaceDrafts.get(target as HTMLElement);
  if (found) return found;
  const draft: Draft = new Map();
  if (scope) scopedDrafts.set(scope, draft);
  else surfaceDrafts.set(target as HTMLElement, draft);
  return draft;
}

/** Repeated rows may share a name; a field whose namesake is still on screen keeps its own key. */
function fieldKey(draft: Draft, field: Field): string | Element {
  const name = field.getAttribute("name");
  if (!name) return field;
  const known = draft.get(name);
  return known && known.element !== field && known.element.isConnected ? field : name;
}

/** Keeps the value found before each edit, so what the system wrote is never credited as typed. */
function rememberValue(event: Event): void {
  const field = event.target;
  if (!isTextField(field)) return;
  const surface = field.closest<HTMLElement>(SURFACE_SELECTOR);
  if (!surface) return;
  const draft = draftOf(surface);
  const key = fieldKey(draft, field);
  const value = fieldValue(field);
  const known = draft.get(key);
  const before = known && sameContent(known.after, value) ? known.before : value;
  draft.set(key, { element: field, before, after: value, freeText: isFreeText(field) });
  searching = field.getAttribute("role") === "combobox" ? { draft, key } : null;
}

function recordTyping(event: Event): void {
  const field = event.target;
  if (!isTextField(field)) return;
  const surface = field.closest<HTMLElement>(SURFACE_SELECTOR);
  if (!surface) return;
  const draft = draftOf(surface);
  const known = draft.get(fieldKey(draft, field));
  if (known) known.after = fieldValue(field);
}

function forgetChosenSearch(): void {
  searching?.draft.delete(searching.key);
  searching = null;
}

function onClick(event: Event): void {
  if (event.target instanceof Element && event.target.closest('[role="option"]'))
    forgetChosenSearch();
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Enter" || !(event.target instanceof Element)) return;
  const listId = event.target.getAttribute("aria-controls");
  if (!listId) return;
  const list = document.querySelector(`#${CSS.escape(listId)}`);
  if (list?.querySelector('[role="option"]')) forgetChosenSearch();
}

let installed = false;

/** Starts following text edits. Idempotent; safe to call during render. */
export function installDiscardGuard(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("focusin", rememberValue, true);
  document.addEventListener("beforeinput", rememberValue, true);
  // Captured first in case a screen stops the event, then read again after masks have run.
  document.addEventListener("input", recordTyping, true);
  document.addEventListener("input", recordTyping);
  document.addEventListener("click", onClick, true);
  document.addEventListener("keydown", onKeyDown, true);
}

installDiscardGuard();

/**
 * Whether the person typed enough in this dialog, or in this discard scope, to ask before
 * discarding. Text the system replaced since no longer exists, so it does not count.
 */
export function hasMeaningfulInput(target: string | HTMLElement): boolean {
  const scoped = typeof target === "string" || Object.hasOwn(target.dataset, "discardScope");
  const edits = [...draftOf(target).values()].filter(({ element, after }) =>
    element.isConnected ? sameContent(fieldValue(element), after) : scoped,
  );
  return isMeaningfulWork(edits);
}

/** Drops what was typed in a scope once its form is gone. */
export function forgetDiscardScope(scope: string): void {
  scopedDrafts.delete(scope);
}
