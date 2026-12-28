import { z } from "zod";

/** Among the typed drafts, so it leaves with them when the person at the computer changes. */
const PREFIX = "lazuli:typed:sent:";
const schema = z.object({ commandId: z.string(), text: z.string() });

/** Left behind only when the page dies before the answer. */
export function notePendingWrite(input: {
  studentId: string;
  commandId: string;
  text: string;
}): void {
  const { studentId, commandId, text } = input;
  sessionStorage.setItem(PREFIX + studentId, JSON.stringify({ commandId, text }));
}
export function clearPendingWrite(studentId: string): void {
  sessionStorage.removeItem(PREFIX + studentId);
}
export function readPendingWrite(studentId: string): z.infer<typeof schema> | null {
  const text = sessionStorage.getItem(PREFIX + studentId);
  if (!text) return null;
  return schema.safeParse(JSON.parse(text)).data ?? null;
}
