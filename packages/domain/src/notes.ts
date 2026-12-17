import { fromMarkdown } from "mdast-util-from-markdown";
const everyone = ["ADMIN", "SYSTEM_ADMIN", "COORDINATOR", "SECRETARY"];
export const noteSubjects = {
  GENERAL: { label: "Geral", roles: everyone },
  PEDAGOGICAL: { label: "Pedagógico", roles: everyone },
  FINANCIAL: { label: "Financeiro", roles: ["ADMIN", "SYSTEM_ADMIN", "SECRETARY"] },
  PERSONAL: { label: "Pessoal", roles: ["ADMIN", "SYSTEM_ADMIN", "COORDINATOR"] },
};
export type NoteSubject = keyof typeof noteSubjects;
export function allowedSubjects(role: string): NoteSubject[] {
  return (Object.keys(noteSubjects) as NoteSubject[]).filter((key) =>
    noteSubjects[key].roles.includes(role),
  );
}
export function mayChangeNote(
  actor: { role: string; id: string },
  note: { authorId: string | null; subject: string },
): boolean {
  return (
    allowedSubjects(actor.role).some((key) => key === note.subject) &&
    (actor.id === note.authorId || actor.role === "ADMIN" || actor.role === "SYSTEM_ADMIN")
  );
}
const allowedNodes = new Set([
  "root",
  "paragraph",
  "text",
  "strong",
  "emphasis",
  "list",
  "listItem",
]);
export function validNoteBody(body: string): boolean {
  if (!body.trim() || body.length > 20000 || body.includes("\0")) return false;
  try {
    const stack: { type: string; children?: unknown[] }[] = [fromMarkdown(body)];
    while (stack.length) {
      const node = stack.pop();
      if (!node || !allowedNodes.has(node.type)) return false;
      if (node.children) stack.push(...(node.children as typeof stack));
    }
    return true;
  } catch {
    return false;
  }
}
