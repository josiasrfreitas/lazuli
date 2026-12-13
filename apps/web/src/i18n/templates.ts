import { formatMessage } from "./format-message";

type Template = { parts: string[]; target: string; specificity: number };

// Server components render Portuguese before the browser knows the saved locale.
// Index by a fixed word at either edge. Never turn interpolated values into regexes.
export function indexTemplates(
  messages: ReadonlyMap<string, string>,
): (text: string) => string | undefined {
  const groups = new Map<string, Template[]>();
  for (const [source, target] of messages) {
    if (!source.includes("{0}")) continue;
    const parts = source.trim().split(/\{\d+\}/u);
    const first = parts[0] ?? "";
    const last = parts.at(-1) ?? "";
    const anchor = first.includes(" ") ? first.split(" ")[0] : last.split(" ").at(-1);
    if (!anchor || !/\p{L}/u.test(anchor)) continue;
    const list = groups.get(anchor) ?? [];
    list.push({ parts, target: target.trim(), specificity: parts.join("").length });
    groups.set(anchor, list);
  }
  for (const list of groups.values())
    list.sort((left, right) => right.specificity - left.specificity);

  return (text: string): string | undefined => {
    for (const word of [text.slice(0, text.indexOf(" ")), text.slice(text.lastIndexOf(" ") + 1)]) {
      for (const { parts, target } of groups.get(word) ?? []) {
        const values = extractValues(text, parts);
        if (values) return formatMessage(target, ...values);
      }
    }
    return undefined;
  };
}

function extractValues(text: string, parts: string[]): string[] | undefined {
  const prefix = parts[0] ?? "";
  if (!text.startsWith(prefix)) return undefined;
  let cursor = prefix.length;
  const values: string[] = [];
  for (let index = 1; index < parts.length; index++) {
    const part = parts[index] ?? "";
    const end = index === parts.length - 1 ? text.length - part.length : text.indexOf(part, cursor);
    if (end < cursor || !text.startsWith(part, end)) return undefined;
    values.push(text.slice(cursor, end));
    cursor = end + part.length;
  }
  return values;
}
