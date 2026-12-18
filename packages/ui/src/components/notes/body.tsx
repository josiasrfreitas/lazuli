import type { ReactElement, ReactNode } from "react";

import { readLines, type Line, type Run } from "./text";

const runs = (items: readonly Run[]): ReactNode =>
  items.map(({ text, bold, italic }, index) => {
    const inner = italic ? <em>{text}</em> : text;
    return bold ? (
      <strong key={index} className="font-semibold">
        {inner}
      </strong>
    ) : (
      <span key={index}>{inner}</span>
    );
  });

/** Lists in lists; a line deeper than its list opens one inside the item above it. */
function List({ lines }: { lines: readonly Line[] }): ReactElement | null {
  const [first] = lines;
  if (!first) return null;
  const items: { line: Line; inside: Line[] }[] = [];
  for (const line of lines) {
    if (line.level > first.level) items.at(-1)?.inside.push(line);
    else items.push({ line, inside: [] });
  }
  const content = items.map(({ line, inside }, index) => (
    <li key={index}>
      <p>{runs(line.runs)}</p>
      <List lines={inside} />
    </li>
  ));
  return first.list === "bullet" ? <ul>{content}</ul> : <ol start={first.number}>{content}</ol>;
}

/** Built from text nodes and five known elements. Nothing in the note is ever read as HTML. */
export function NoteBody({ body }: { body: string }): ReactElement {
  const blocks: Line[][] = [];
  for (const line of readLines(body)) {
    const block = blocks.at(-1);
    const base = block?.[0];
    if (line.list && base?.list && (line.level > base.level || line.list === base.list))
      block?.push(line);
    else blocks.push([line]);
  }
  return (
    <div className="lz-note-prose" translate="no">
      {blocks.map((block, index) =>
        block[0]?.list ? (
          <List key={index} lines={block} />
        ) : (
          <p key={index}>{block[0] && block[0].runs.length > 0 ? runs(block[0].runs) : <br />}</p>
        ),
      )}
    </div>
  );
}
