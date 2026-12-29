import { forgetTyped, keepTyped, lastTyped, openTyped, typedDraft } from "~/lib/typed-drafts";
import type { SheetDraft } from "./sheet-state";
import type { SheetTarget } from "./store";

const PREFIX = "sheet:";
const keyOf = ({ mode, enrollmentId }: SheetTarget): string =>
  `${PREFIX}${mode}:${enrollmentId ?? ""}`;

/** What was typed in the sheet of each enrollment, while the tab is open. */
export const sheetDraft = (studentId: string, target: SheetTarget): SheetDraft | null =>
  (typedDraft(studentId, keyOf(target))?.value as SheetDraft | undefined) ?? null;
export const lastSheetDraft = (studentId: string): SheetDraft | null =>
  (lastTyped(studentId, PREFIX)?.value as SheetDraft | undefined) ?? null;
export function keepSheet(studentId: string, { target, ...typed }: SheetDraft): void {
  // Where it came from is of that visit only.
  const { back: _back, ...here } = target;
  keepTyped(
    { owner: studentId, key: keyOf(target) },
    { seen: null, value: { target: here, ...typed }, inMemory: true },
  );
}
/** While the sheet is on the screen. */
export const openedSheet = (studentId: string, target: SheetTarget): (() => void) =>
  openTyped(studentId, keyOf(target));
export const forgetSheet = (studentId: string, target: SheetTarget): void =>
  forgetTyped(studentId, keyOf(target));
