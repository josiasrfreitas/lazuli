"use client";

import {
  Table,
  TableBody,
  TableContainer,
  TableHeader,
  TableRow,
} from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import type { ReactElement, ReactNode } from "react";
import { Streamdown, type Components, type ExtraProps } from "streamdown";

import { elementsCopy } from "./copy";
import motion from "./motion.module.css";

/** `ExtraProps` carries the syntax-tree node Streamdown passes to every component; not rendered. */
type Children = { children?: ReactNode } & ExtraProps;

// The lint rule on identifier length rejects the one-letter tag name as an object key.
const ANCHOR_TAG = "a";

// No query, fragment, encoded path, protocol or dynamic segment can carry model data.
const appPaths = new Set(["/", "/analytics"]);
const allowed = [
  "p",
  "span",
  "a",
  "strong",
  "em",
  "del",
  "br",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "blockquote",
  "code",
  "pre",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
];

function AnswerLink({ children, href }: Children & { href?: string | undefined }): ReactElement {
  if (!href || !appPaths.has(href)) {
    return (
      <span>
        {children}
        {href && children !== href ? ` (${href})` : null}
      </span>
    );
  }
  return (
    <a
      className="text-interactive underline underline-offset-4"
      href={href}
      rel="noreferrer noopener"
      target="_blank"
    >
      {children}
      <span className="sr-only"> ({elementsCopy.openLink})</span>
    </a>
  );
}

const components: Components = {
  [ANCHOR_TAG]: AnswerLink,
  strong: ({ children }: Children) => (
    <strong className="font-semibold text-heading">{children}</strong>
  ),
  ul: ({ children }: Children) => (
    <ul className="grid list-disc gap-1 pl-5 text-body text-foreground">{children}</ul>
  ),
  ol: ({ children }: Children) => (
    <ol className="grid list-decimal gap-1 pl-5 text-body text-foreground">{children}</ol>
  ),
  li: ({ children }: Children) => <li className="pl-1">{children}</li>,
  h1: ({ children }: Children) => <Heading level={1}>{children}</Heading>,
  h2: ({ children }: Children) => <Heading level={2}>{children}</Heading>,
  h3: ({ children }: Children) => <Heading level={3}>{children}</Heading>,
  h4: ({ children }: Children) => <Heading level={4}>{children}</Heading>,
  h5: ({ children }: Children) => <Heading level={5}>{children}</Heading>,
  h6: ({ children }: Children) => <Heading level={6}>{children}</Heading>,
  hr: () => <hr className="border-border" />,
  blockquote: ({ children }: Children) => (
    <blockquote className="border-l-2 border-border-strong pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  inlineCode: ({ children }: Children) => (
    <code className="rounded-sm bg-muted px-1 font-mono text-caption text-foreground">
      {children}
    </code>
  ),
  code: ({ children }: Children) => <code className="font-mono text-caption">{children}</code>,
  pre: ({ children }: Children) => (
    <pre className="scrollbar-subtle overflow-x-auto rounded-md bg-muted p-3 text-foreground">
      {children}
    </pre>
  ),
  table: ({ children }: Children) => (
    <TableContainer>
      <Table density="dense">{children}</Table>
    </TableContainer>
  ),
  thead: ({ children }: Children) => <TableHeader>{children}</TableHeader>,
  tbody: ({ children }: Children) => <TableBody>{children}</TableBody>,
  tr: ({ children }: Children) => <TableRow>{children}</TableRow>,
  th: ({ children }: Children) => <TableHead>{children}</TableHead>,
  td: ({ children }: Children) => <TableCell>{children}</TableCell>,
};

function Heading({ children, level }: Children & { level: number }): ReactElement {
  // A reply sits under the page title and the turn; every markdown heading level renders as h3.
  // The level it was written at stays on it, for a chat that tells them apart.
  return (
    <h3 className="text-control font-semibold text-heading" data-level={level}>
      {children}
    </h3>
  );
}

/** The assistant's reply as markdown, tolerant of the unfinished syntax of a streaming answer. */
const WORD_FADE = { animation: "fadeIn", duration: 150, sep: "word" } as const;
const staticClass = "grid min-w-0 gap-3 text-body text-foreground [overflow-wrap:anywhere]";
const streamingClass = `${staticClass} ${motion.streaming}`;

export function Markdown({
  children,
  streaming,
}: {
  children: string;
  streaming: boolean;
}): ReactElement {
  return (
    <Streamdown
      // While streaming, Streamdown marks each new word and motion.module.css fades it in
      // (opacity only, off under reduced motion). A finished answer renders without the marks.
      animated={streaming ? WORD_FADE : false}
      className={streaming ? streamingClass : staticClass}
      components={components}
      controls={false}
      allowedElements={allowed}
      skipHtml
      rehypePlugins={[]}
      // Preserve the address for AnswerLink's text node. Only exact app paths become anchors.
      urlTransform={(url, key) => (key === "href" ? url : "")}
      isAnimating={streaming}
      mode={streaming ? "streaming" : "static"}
    >
      {children}
    </Streamdown>
  );
}
