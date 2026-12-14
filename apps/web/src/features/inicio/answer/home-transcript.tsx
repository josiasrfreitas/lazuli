"use client";

import copyPt from "../../../i18n/pt";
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

import { elementsCopy } from "../../chat-elements/copy";
import { AnswerActions } from "../../chat-elements/message-actions";
import { CatalogAnswer, fixedReply } from "../../chat-elements/catalog-answer";
import motion from "../../chat-elements/motion.module.css";
import { AnswerCard, type PinControl } from "./answer-card";

/*
 * The Início's conversation: the chat laboratory's transcript (`chat-elements/transcript.tsx`,
 * PR 384) with each answer's data drawn as one framed `AnswerCard` instead of the bare blocks. The
 * scrolling, the following of a streaming answer, the anchoring of each question and the error and
 * refusal notices are the laboratory's, unchanged. Once 384 lands, `Transcript` could take an
 * `answer` render prop and this file would go.
 */

const Markdown = lazy(() =>
  import("../../chat-elements/markdown").then((module) => ({ default: module.Markdown })),
);

export type AnswerExtras = {
  pin?: (message: ChatUIMessage) => PinControl | undefined;
  exportSlot?: (message: ChatUIMessage) => ReactNode;
};

export function HomeTranscript({
  error,
  messages,
  onRetry,
  status,
  extras = {},
}: {
  error: Error | undefined;
  messages: ChatUIMessage[];
  onRetry: () => void;
  status: ChatStatus;
  extras?: AnswerExtras | undefined;
}): ReactElement {
  const busy = status === "submitted" || status === "streaming";
  const lastMessage = messages.at(-1);
  const refusal = chatRefusalOf(error);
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
                  extras={extras}
                  live={!restored.has(message.id)}
                  message={message}
                  streaming={busy && message === lastMessage}
                />
              </MessageScrollerItem>
            ))}
            {status === "submitted" ? (
              <MessageScrollerItem>
                <Entering>
                  <Thinking />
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
            {error && !refusal ? (
              <MessageScrollerItem>
                <Entering>
                  <RequestFailed error={error} onRetry={onRetry} />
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

function Thinking(): ReactElement {
  return (
    <Trace>
      <TraceLine role="status" status="running">
        <TraceIcon>
          <LoaderCircle className="animate-spin motion-reduce:animate-none" />
        </TraceIcon>
        <TraceTitle>{labCopy.thinking}</TraceTitle>
      </TraceLine>
    </Trace>
  );
}

function RequestFailed({ error, onRetry }: { error: Error; onRetry: () => void }): ReactElement {
  return (
    <Alert variant="destructive">
      <AlertContent>
        <AlertTitle>{labCopy.requestFailed}</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </AlertContent>
      <AlertAction>
        <Button onClick={onRetry} size="sm" variant="secondary">
          {labCopy.retry}
        </Button>
      </AlertAction>
    </Alert>
  );
}

function Entering({ children }: { children: ReactNode }): ReactElement {
  return <div className={motion.enter}>{children}</div>;
}

function answerText(message: ChatUIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text.trim()] : []))
    .filter((text) => text.length > 0)
    .join("\n\n");
}

function Turn({
  live,
  message,
  streaming,
  extras,
}: {
  live: boolean;
  message: ChatUIMessage;
  streaming: boolean;
  extras: AnswerExtras;
}): ReactElement {
  if (message.role === "user") {
    const question = (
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
    return live ? <Entering>{question}</Entering> : question;
  }
  if (fixedReply(message))
    return (
      <Message>
        <MessageContent>
          <MessageHeader className="sr-only">{labCopy.assistant}</MessageHeader>
          <CatalogAnswer message={message} />
        </MessageContent>
      </Message>
    );
  const text = answerText(message);
  const enter = live ? `grid gap-3 ${motion.enter}` : "grid gap-3";
  return (
    <Message>
      <MessageContent>
        <MessageHeader className="sr-only">{labCopy.assistant}</MessageHeader>
        {message.parts.map((part, index) =>
          part.type === "text" ? (
            <div className={enter} key={`${message.id}-${index}`}>
              <Suspense
                fallback={
                  <div className="grid min-w-0 gap-3 whitespace-pre-wrap text-body text-foreground">
                    {part.text}
                  </div>
                }
              >
                <Markdown streaming={streaming && part.state === "streaming"}>{part.text}</Markdown>
              </Suspense>
            </div>
          ) : null,
        )}
        {message.parts.some((part) => part.type === "data-chart-placeholder") ? (
          // After a reload the tab keeps no rows, only this note (as the shared transcript does).
          <p className={`text-caption text-muted-foreground ${motion.status}`}>
            {copyPt.chatAskAgain}
          </p>
        ) : null}
        <AnswerCard
          exportSlot={extras.exportSlot?.(message)}
          message={message}
          pin={extras.pin?.(message)}
        />
        {!streaming && text.length > 0 ? <AnswerActions text={text} /> : null}
      </MessageContent>
    </Message>
  );
}
