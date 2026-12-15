"use client";
import { SourcedText } from "./sourced-text";

import type { ChatUIMessage } from "@lazuli/api";
import {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Bubble } from "@lazuli/ui/components/bubble";
import { Button } from "@lazuli/ui/components/button";
import { Message, MessageContent, MessageHeader } from "@lazuli/ui/components/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@lazuli/ui/components/message-scroller";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@lazuli/ui/components/trace";
import type { ChatStatus } from "ai";
import { LoaderCircle } from "lucide-react";
import { lazy, Suspense, useState, type ReactElement, type ReactNode } from "react";

import { labCopy } from "~/features/chat-lab/copy";
import { ChatRefusalNotice } from "~/features/chat-usage/chat-notice";
import { chatRefusalOf } from "~/features/chat-usage/refusal";

import { elementsCopy } from "./copy";
import motion from "./motion.module.css";

import { AnswerActions } from "./message-actions";
import { CatalogAnswer, fixedReply, readFailed } from "./catalog-answer";
import copyPt from "../../i18n/pt";

const Markdown = lazy(() => import("./markdown").then((module) => ({ default: module.Markdown })));

/**
 * The conversation: the only part of the page that scrolls. It follows the answer while it
 * streams, stops following when the person scrolls away, and anchors each new question at the top.
 */
export function Transcript({
  error,
  messages,
  onRetry,
  status,
}: {
  error: Error | undefined;
  messages: ChatUIMessage[];
  onRetry: () => void;
  status: ChatStatus;
}): ReactElement {
  const busy = status === "submitted" || status === "streaming";
  const lastMessage = messages.at(-1);
  const refusal = chatRefusalOf(error);
  // Messages already there when the transcript mounts (restored from the tab) appear as they are;
  // only those that arrive afterwards rise into place.
  const [restored] = useState(() => new Set(messages.map((message) => message.id)));
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller>
        <MessageScrollerViewport aria-label={elementsCopy.conversationLabel}>
          <MessageScrollerContent aria-busy={busy}>
            {messages.map((message) => (
              <MessageScrollerItem
                key={message.id}
                messageId={message.id}
                scrollAnchor={message.role === "user"}
              >
                <Turn
                  live={!restored.has(message.id)}
                  message={message}
                  onRetry={!busy && message === lastMessage ? onRetry : undefined}
                  streaming={busy && message === lastMessage}
                />
              </MessageScrollerItem>
            ))}
            {status === "submitted" ? (
              <MessageScrollerItem>
                <Entering>
                  <Trace>
                    <TraceLine role="status" status="running">
                      <TraceIcon>
                        <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                      </TraceIcon>
                      <TraceTitle>{labCopy.thinking}</TraceTitle>
                    </TraceLine>
                  </Trace>
                </Entering>
              </MessageScrollerItem>
            ) : null}
            {refusal ? (
              <MessageScrollerItem>
                <Entering>
                  <ChatRefusalNotice now={new Date()} refusal={refusal} />
                </Entering>
              </MessageScrollerItem>
            ) : null}
            {error && !refusal && !readFailed(lastMessage) ? (
              <MessageScrollerItem>
                <Entering>
                  <RequestFailed message={error.message} onRetry={onRetry} />
                </Entering>
              </MessageScrollerItem>
            ) : null}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton aria-label={elementsCopy.scrollToEnd} />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

const blockEnter = `grid gap-3 ${motion.enter}`;

/** The person's question as a compact bubble on the right. */
function Question({ message }: { message: ChatUIMessage }): ReactElement {
  return (
    <Message align="end">
      <MessageContent>
        <MessageHeader className="sr-only">{labCopy.you}</MessageHeader>
        {message.parts.map((part, index) =>
          part.type === "text" ? (
            <Bubble align="end" key={`${message.id}-${index}`}>
              {part.text}
            </Bubble>
          ) : null,
        )}
      </MessageContent>
    </Message>
  );
}

function RequestFailed({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}): ReactElement {
  return (
    <Alert variant="destructive">
      <AlertContent>
        <AlertTitle>{labCopy.requestFailed}</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </AlertContent>
      <AlertAction>
        <Button onClick={onRetry} size="sm" variant="secondary">
          {labCopy.retry}
        </Button>
      </AlertAction>
    </Alert>
  );
}

/** Rises into place once, when it first appears (motion.module.css). */
function Entering({ children }: { children: ReactNode }): ReactElement {
  return <div className={motion.enter}>{children}</div>;
}

function blockKey({
  id,
  index,
  part,
}: {
  id: string;
  index: number;
  part: ChatUIMessage["parts"][number];
}): string {
  return part.type === "text"
    ? `${id}-${index}`
    : `${id}-${index}-${"state" in part ? part.state : ""}`;
}

function answerBlock(
  part: ChatUIMessage["parts"][number],
  { streaming, message }: { streaming: boolean; message: ChatUIMessage },
): ReactElement | null {
  if (part.type === "text") {
    const source = message.parts.find(
      (entry) => entry.type === "data-sources" && part.text.startsWith(entry.data.text),
    );
    if (source?.type === "data-sources") return <SourcedText {...source.data} text={part.text} />;
  }
  if (part.type === "data-chart-placeholder")
    return (
      <Entering>
        <p className="text-caption text-muted-foreground">{copyPt.chatAskAgain}</p>
      </Entering>
    );
  if (part.type === "text")
    return (
      <Suspense
        fallback={
          <div
            className={`grid min-w-0 gap-3 whitespace-pre-wrap text-body text-foreground ${motion.status}`}
          >
            {part.text}
          </div>
        }
      >
        <Markdown streaming={streaming && part.state === "streaming"}>{part.text}</Markdown>
      </Suspense>
    );
  return null;
}

function answerText(message: ChatUIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text.trim()] : []))
    .filter((text) => text.length > 0)
    .join("\n\n");
}

/** The person's question as a compact bubble on the right; the answer as flowing text. */
function Turn({
  onRetry,
  live,
  message,
  streaming,
}: {
  /** False for a message restored from the tab: its blocks appear without motion. */
  live: boolean;
  message: ChatUIMessage;
  streaming: boolean;
  onRetry: (() => void) | undefined;
}): ReactElement {
  if (message.role === "user")
    return live ? (
      <Entering>
        <Question message={message} />
      </Entering>
    ) : (
      <Question message={message} />
    );
  const fixed = fixedReply(message);
  const text = fixed ? "" : answerText(message);
  return (
    <Message>
      <MessageContent>
        <MessageHeader className="sr-only">{labCopy.assistant}</MessageHeader>
        {message.parts.map((part, index) => {
          if (fixed) return null;
          const block = answerBlock(part, { streaming, message });
          return block === null ? null : (
            // Each answer block rises into place as it arrives.
            // A tool block is keyed by its state too, so its result replaces the running line
            // by entering, not by snapping in place.
            <div
              className={live ? blockEnter : "grid gap-3"}
              key={blockKey({ id: message.id, index, part })}
            >
              {block}
            </div>
          );
        })}
        <CatalogAnswer message={message} streaming={streaming} onRetry={onRetry} />
        {!streaming && text.length > 0 ? <AnswerActions text={text} /> : null}
      </MessageContent>
    </Message>
  );
}
