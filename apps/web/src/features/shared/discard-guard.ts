/**
 * Shared rule for "Descartar alterações": closing a form only asks for confirmation once the person
 * has typed something worth keeping. Switches, checkboxes, pills, selects, calendar picks and a
 * single stray letter do not count; at least one word typed (or erased) in a text field does.
 *
 * The rule reads the DOM instead of each screen's own dirty flag, so every dialog that renders
 * `DiscardRegistrationDialog` follows it without per-screen wiring. A text field's value is
 * captured when it receives focus; typing always needs focus first, so the capture is the value
 * before the person's edit, even for controlled and masked inputs.
 */

/** Characters that make an edit count as a word: letters (any script) and digits. */
const WORD_CHARACTER = /[\p{L}\p{N}]/gu;
/** A word is at least this many letters or digits changed in one field. */
export const MEANINGFUL_TEXT_LENGTH = 3;

const TEXT_INPUT_TYPES = new Set(["", "text", "email", "tel", "url", "number"]);
const FIELD_SELECTOR = "input, textarea, [contenteditable='true']";

function wordLength(value: string): number {
  return value.match(WORD_CHARACTER)?.length ?? 0;
}

/** Counts the letters and digits that differ between two values, ignoring a shared prefix/suffix. */
export function changedWordCharacters(before: string, after: string): number {
  if (before === after) return 0;
  let start = 0;
  const limit = Math.min(before.length, after.length);
  while (start < limit && before[start] === after[start]) start += 1;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore -= 1;
    endAfter -= 1;
  }
  const removed = wordLength(before.slice(start, endBefore));
  const added = wordLength(after.slice(start, endAfter));
  return Math.max(removed, added);
}

/**
 * Whether one field's edit is enough to ask before discarding. Decimal fields (grades, amounts)
 * count on any change: a single digit there is the whole datum.
 */
export function isMeaningfulEdit(
  before: string,
  { after, kind = "text" }: { after: string; kind?: "text" | "decimal" },
): boolean {
  if (kind === "decimal") return before.trim() !== after.trim();
  return changedWordCharacters(before, after) >= MEANINGFUL_TEXT_LENGTH;
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
const initialValues = new WeakMap<Element, string>();

function isTextField(element: Element): element is Field {
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement) {
    if (!TEXT_INPUT_TYPES.has(element.type)) return false;
    // A search box or combobox filter is a lookup, not information about the record.
    return element.getAttribute("role") !== "combobox";
  }
  return element instanceof HTMLElement && element.isContentEditable;
}

function fieldValue(field: Field): string {
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) return field.value;
  return field.textContent ?? "";
}

function fieldKind(field: Field): "text" | "decimal" {
  return field.getAttribute("inputmode") === "decimal" ? "decimal" : "text";
}

function rememberInitialValue(event: FocusEvent): void {
  const target = event.target;
  if (!(target instanceof Element) || initialValues.has(target) || !isTextField(target)) return;
  initialValues.set(target, fieldValue(target));
}

let installed = false;

/** Starts capturing text-field values on focus. Idempotent; safe to call during render. */
export function installDiscardGuard(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("focusin", rememberInitialValue, true);
}

installDiscardGuard();

/** Whether any text field inside `container` holds a meaningful edit since it was first focused. */
export function hasMeaningfulInput(container: ParentNode): boolean {
  for (const element of container.querySelectorAll(FIELD_SELECTOR)) {
    if (!isTextField(element)) continue;
    const before = initialValues.get(element);
    if (before === undefined) continue;
    if (isMeaningfulEdit(before, { after: fieldValue(element), kind: fieldKind(element) }))
      return true;
  }
  return false;
}
