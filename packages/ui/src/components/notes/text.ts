import type { JSONContent } from "@tiptap/react";

/**
 * A note is the literal text someone typed. Only four things get a shape: `**bold**`, `*italic*`,
 * `- ` or `1. ` lists, and line breaks. Anything else is shown as written. A line whose
 * shape would not come back as the very same characters stays plain, so opening and saving never
 * changes a note.
 */
export type Run = { text: string; bold: boolean; italic: boolean };
export type Line = {
  runs: Run[];
  level: number;
  list: "bullet" | "ordered" | null;
  number: number;
};

const BOLD = /\*\*(?=\S)((?:(?!\*\*).|\*(?=\*\*(?!\*)))+?)(?<=\S)\*\*(?!\*)/u;
const ITALIC = /(?<!\*)\*(?=[^\s*])([^*]*[^\s*])\*(?!\*)/u;

function italics(text: string, bold: boolean): Run[] {
  const match = ITALIC.exec(text);
  if (!match) return text ? [{ text, bold, italic: false }] : [];
  return [
    ...italics(text.slice(0, match.index), bold),
    { text: match[1] ?? "", bold, italic: true },
    ...italics(text.slice(match.index + match[0].length), bold),
  ];
}
function runsOf(text: string): Run[] {
  const match = BOLD.exec(text);
  if (!match) return italics(text, false);
  return [
    ...italics(text.slice(0, match.index), false),
    ...italics(match[1] ?? "", true),
    ...runsOf(text.slice(match.index + match[0].length)),
  ];
}

const wrap = (text: string, mark: string): string => {
  const inner = text.trim();
  if (!inner) return text;
  const start = text.indexOf(inner);
  return `${text.slice(0, start)}${mark}${inner}${mark}${text.slice(start + inner.length)}`;
};
export function writeRuns(runs: readonly Run[]): string {
  const groups: { bold: boolean; text: string }[] = [];
  for (const { text, bold, italic } of runs) {
    const written = italic ? wrap(text, "*") : text;
    const group = groups.at(-1);
    if (group?.bold === bold) group.text += written;
    else groups.push({ bold, text: written });
  }
  return groups.map(({ bold, text }) => (bold ? wrap(text, "**") : text)).join("");
}

const safeRuns = (text: string): Run[] => {
  const runs = runsOf(text);
  return writeRuns(runs) === text ? runs : [{ text, bold: false, italic: false }];
};

type Opened = { list: Line["list"]; number: number };
type Marked = { level: number; list: "bullet" | "ordered"; number: number; text: string };

const INDENT = 2;
function listMark(raw: string): Marked | null {
  const match = /^( *)(?:-|([1-9]\d{0,3})\.) (.*)$/u.exec(raw);
  const [, indent = "", number, text = ""] = match ?? [];
  if (!match || indent.length % INDENT !== 0) return null;
  return {
    level: indent.length / INDENT,
    list: number ? "ordered" : "bullet",
    number: Number(number ?? 1),
    text,
  };
}

/** A list goes on, or a new one starts; a number out of order or a line too deep is just text. */
function fits(mark: Marked, open: readonly Opened[]): boolean {
  const before = open.at(mark.level);
  if (mark.level > open.length) return false;
  if (!before || mark.level === open.length) return true;
  return before.list === mark.list && (mark.list === "bullet" || mark.number === before.number + 1);
}

export function readLines(body: string): Line[] {
  const open: Opened[] = [];
  return body.split("\n").map((raw) => {
    const mark = listMark(raw);
    if (!mark || !fits(mark, open)) {
      open.length = 0;
      return { runs: safeRuns(raw), level: 0, list: null, number: 1 };
    }
    const { level, list, number, text } = mark;
    open.length = level;
    open.push({ list, number });
    return { runs: safeRuns(text), level, list, number };
  });
}

const toText = (runs: readonly Run[]): JSONContent[] =>
  runs.map(({ text, bold, italic }) => ({
    type: "text",
    text,
    ...(bold || italic
      ? { marks: [...(bold ? [{ type: "bold" }] : []), ...(italic ? [{ type: "italic" }] : [])] }
      : {}),
  }));

/** One paragraph a line, so every break, blank ones included, is a thing in the document. */
export function toDocument(body: string): JSONContent {
  const content: JSONContent[] = [];
  const open: JSONContent[] = [];
  for (const line of readLines(body)) {
    const paragraph: JSONContent = { type: "paragraph", content: toText(line.runs) };
    if (!line.list) {
      open.length = 0;
      content.push(paragraph);
      continue;
    }
    open.length = Math.min(open.length, line.level + 1);
    let list = open[line.level];
    if (!list) {
      list =
        line.list === "bullet"
          ? { type: "bulletList", content: [] }
          : { type: "orderedList", attrs: { start: line.number }, content: [] };
      const parent = open[line.level - 1]?.content?.at(-1)?.content ?? content;
      parent.push(list);
      open[line.level] = list;
    }
    list.content?.push({ type: "listItem", content: [paragraph] });
  }
  return { type: "doc", content };
}

const marked = (node: JSONContent, type: string): boolean =>
  node.marks?.some((mark) => mark.type === type) ?? false;
const lineOf = (node: JSONContent): string =>
  writeRuns(
    (node.content ?? []).map((child) => ({
      text: child.text ?? "",
      bold: marked(child, "bold"),
      italic: marked(child, "italic"),
    })),
  );

function listLines(list: JSONContent, level: number): string[] {
  const start = Number(list.attrs?.start ?? 1);
  return (list.content ?? []).flatMap((item, index) => {
    const mark = list.type === "bulletList" ? "-" : `${start + index}.`;
    const [first, ...inside] = item.content ?? [];
    return [
      ...(first ? [`${"  ".repeat(level)}${mark} ${lineOf(first)}`] : []),
      ...inside.flatMap((node) => linesOf(node, level + 1)),
    ];
  });
}
function linesOf(node: JSONContent, level: number): string[] {
  if (node.type === "paragraph") return [lineOf(node)];
  return node.type === "bulletList" || node.type === "orderedList" ? listLines(node, level) : [];
}

export function fromDocument(document: JSONContent): string {
  return (document.content ?? []).flatMap((node) => linesOf(node, 0)).join("\n");
}

/** Only on paste, and in sight before saving: WhatsApp marks bold and italic in its own way. */
export const fromWhatsApp = (text: string): string =>
  text
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(/^[•·] ?/u, "- ")
        .replaceAll(/(^|[\s(])\*([^\s*](?:[^*]*[^\s*])?)\*(?=$|[\s).,;:!?])/gu, "$1**$2**")
        .replaceAll(/(^|[\s(])_([^\s_](?:[^_]*[^\s_])?)_(?=$|[\s).,;:!?])/gu, "$1*$2*"),
    )
    .join("\n");

/** For a glimpse of the note: the words, without the marks. */
export const plainText = (body: string): string =>
  readLines(body)
    .map((line) => line.runs.map((run) => run.text).join(""))
    .join(" ")
    .replaceAll(/\s+/gu, " ")
    .trim();
