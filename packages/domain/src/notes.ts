import { fromMarkdown } from "mdast-util-from-markdown";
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
