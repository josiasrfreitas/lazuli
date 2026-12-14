"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { CircleCheck, LoaderCircle } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { RenderBlocks, type BlockLayout } from "../blocks/render-blocks";
import { InvalidRequest, NoMetric, PermissionRefusal } from "../blocks/result-states";
import { SpreadsheetAction } from "../blocks/spreadsheet-action";
import type { AnswerPart } from "../fixtures/chat";
import motion from "../motion.module.css";
import { Bubble, Message, MessageContent } from "./primitives";
import { partProgress, type LiveTurn } from "./use-chat-player";

/*
 * One turn of the conversation: the question as a bubble on the right, the answer as flowing text
 * followed by its blocks. Each piece rises into place as it arrives; a pending block shows its frame
 * with a sweep. Alternatives may replace how blocks are shown (`renderBlocks`).
 */

export type BlocksRenderer = (input: {
  part: Extract<AnswerPart, { kind: "blocks" }>;
  shown: number;
  running: boolean;
  turnId: string;
}) => ReactNode;

export function StreamingText({
  text,
  shown,
  running,
  className,
}: {
  text: string;
  shown: number;
  running: boolean;
  className?: string | undefined;
}): ReactElement {
  const words = text.split(" ").slice(0, shown);
  return (
    <p className={cn("max-w-prose text-body text-foreground", className)}>
      {words.map((word, index) => (
        <span className={running ? motion.word : undefined} key={`${index}-${word}`}>
          {index > 0 ? " " : ""}
          {word}
        </span>
      ))}
      {running ? <span aria-hidden="true" className={motion.caret} /> : null}
    </p>
  );
}

/** The read's trace: consulting, then laying out the blocks, then what was read. */
export function TraceLine({
  text,
  running,
  arriving = false,
}: {
  text: string;
  running: boolean;
  arriving?: boolean;
}): ReactElement {
  const label = arriving ? "Montando a resposta…" : "Consultando os dados…";
  return (
    <p
      className={cn(
        "flex w-fit items-center gap-2 rounded-sm text-caption text-muted-foreground",
        running && motion.shimmer,
        motion.fade,
      )}
      role={running ? "status" : undefined}
    >
      {running ? (
        <LoaderCircle
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none"
        />
      ) : (
        <CircleCheck aria-hidden="true" className="size-4" />
      )}
      {running ? label : text}
    </p>
  );
}

/** The default way to show an answer's blocks: inline, at the width of the conversation. */
export function inlineBlocks(layout: BlockLayout = {}): BlocksRenderer {
  return function InlineBlocks({ part, shown, running }) {
    const arrived = part.blocks.slice(0, Math.max(shown - 1, 0));
    const pending = running && arrived.length < part.blocks.length;
    const title = part.blocks.find((block) => block.type === "chart")?.title ?? "Resposta";
    return (
      <div className="grid gap-3">
        <TraceLine arriving={shown > 1} running={running} text={part.trace} />
        {arrived.length > 0 ? (
          <div className="grid gap-3 rounded-lg bg-card p-4">
            <RenderBlocks blocks={arrived} layout={layout} results={part.results} />
            {pending ? null : (
              <div className={cn("flex justify-end", motion.fade)}>
                <SpreadsheetAction title={title} />
              </div>
            )}
          </div>
        ) : null}
        {pending && arrived.length > 0 ? (
          <span className={cn("block h-40 rounded-lg bg-muted", motion.shimmer)} />
        ) : null}
      </div>
    );
  };
}

export type CardWrapper = (card: ReactElement) => ReactNode;

function PartView(input: {
  part: AnswerPart;
  shown: number;
  running: boolean;
  turnId: string;
  renderBlocks: BlocksRenderer;
  wrapCard: CardWrapper | undefined;
  onAsk: (question: string) => void;
}): ReactNode {
  const { part, shown, running } = input;
  if (shown === 0) return null;
  if (part.kind === "text")
    return <StreamingText running={running} shown={shown} text={part.text} />;
  if (part.kind === "blocks")
    return input.renderBlocks({ part, shown, running, turnId: input.turnId });
  if (shown < 2) return <TraceLine running text="" />;
  const card = {
    refusal: () => <PermissionRefusal dataName={part.kind === "refusal" ? part.dataName : ""} />,
    "no-metric": () => (
      <NoMetric nearby={part.kind === "no-metric" ? part.nearby : []} onAsk={input.onAsk} />
    ),
    invalid: () => <InvalidRequest message={part.kind === "invalid" ? part.message : ""} />,
  }[part.kind];
  const wrapped = <div className={motion.enter}>{card()}</div>;
  return input.wrapCard ? input.wrapCard(wrapped) : wrapped;
}

export function TurnView({
  live,
  renderBlocks,
  wrapCard,
  onAsk,
}: {
  live: LiveTurn;
  renderBlocks: BlocksRenderer;
  /** Where a refusal or a "no metric" card goes; inline by default. */
  wrapCard?: CardWrapper;
  onAsk: (question: string) => void;
}): ReactElement {
  const progress = partProgress({ turn: live.turn, step: live.step });
  return (
    <div className="grid gap-4">
      <Message align="end" className={motion.enter}>
        <MessageContent>
          <span className="sr-only">Você</span>
          <Bubble>{live.turn.question}</Bubble>
        </MessageContent>
      </Message>
      <Message>
        <MessageContent>
          <span className="sr-only">Assistente</span>
          {live.turn.answer.map((part, index) => (
            <PartView
              key={`${live.turn.id}-${index}`}
              onAsk={onAsk}
              part={part}
              renderBlocks={renderBlocks}
              running={(progress[index]?.running ?? false) && !live.stopped}
              shown={progress[index]?.shown ?? 0}
              turnId={live.turn.id}
              wrapCard={wrapCard}
            />
          ))}
          {live.stopped ? (
            <p className={cn("text-caption text-muted-foreground", motion.fade)}>
              Resposta interrompida.
            </p>
          ) : null}
        </MessageContent>
      </Message>
    </div>
  );
}
