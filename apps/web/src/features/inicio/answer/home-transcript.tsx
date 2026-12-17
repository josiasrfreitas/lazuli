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

import type { ChatStatus } from "ai";
import { lazy, Suspense, useState, type ReactElement, type ReactNode } from "react";

import { labCopy } from "~/features/chat-lab/copy";
import { ChatRefusalNotice } from "~/features/chat-usage/chat-notice";
import { chatRefusalOf } from "~/features/chat-usage/refusal";

import { elementsCopy } from "../../chat-elements/copy";
import { sourcedText } from "../../chat-elements/sourced-text";
import { AnswerActions } from "../../chat-elements/message-actions";
import { CatalogAnswer, fixedReply, readFailed } from "../../chat-elements/catalog-answer";
import motion from "../../chat-elements/motion.module.css";
import { AnswerCard, answerParts, AnswerPending, type PinControl } from "./answer-card";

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
  const pending = busy && !begun(lastMessage);
  const shown = pending ? withoutEmptyAnswer(messages) : messages;
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller>
        <MessageScrollerViewport aria-label={elementsCopy.conversationLabel}>
          <MessageScrollerContent aria-busy={busy}>
            {shown.map((message) => (
              <MessageScrollerItem
                key={message.id}
                messageId={message.id}
                scrollAnchor={message.role === "user"}
              >
                <Turn
                  extras={extras}
                  live={!restored.has(message.id)}
                  message={message}
                  onRetry={!busy && message === lastMessage ? onRetry : undefined}
                  streaming={busy && message === lastMessage}
                />
              </MessageScrollerItem>
            ))}
            {pending ? <PendingTurn /> : null}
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

/** In the same frame as an answer, so its text has the same size. */
function PendingTurn(): ReactElement {
  return (
    <MessageScrollerItem>
      <Message>
        <MessageContent>
          <AnswerPending />
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  );
}

/** An answer with nothing to show yet would push `AnswerPending` down by an empty line. */
function withoutEmptyAnswer(messages: ChatUIMessage[]): ChatUIMessage[] {
  return messages.at(-1)?.role === "assistant" ? messages.slice(0, -1) : messages;
}

/** Whether the answer has something to show; until then its place is held by `AnswerPending`. */
function begun(message: ChatUIMessage | undefined): boolean {
  if (message?.role !== "assistant") return false;
  return (
    answerText(message).length > 0 || fixedReply(message) !== null || answerParts(message) !== null
  );
}

function Question({ live, message }: { live: boolean; message: ChatUIMessage }): ReactElement {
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

type TurnProps = {
  live: boolean;
  message: ChatUIMessage;
  streaming: boolean;
  onRetry: (() => void) | undefined;
  extras: AnswerExtras;
};

function Turn({ onRetry, live, message, streaming, extras }: TurnProps): ReactElement {
  if (message.role === "user") return <Question live={live} message={message} />;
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
              {sourcedText(message, part.text) ?? (
                <Suspense
                  fallback={
                    <div className="grid min-w-0 gap-3 whitespace-pre-wrap text-body text-foreground">
                      {part.text}
                    </div>
                  }
                >
                  <Markdown streaming={streaming && part.state === "streaming"}>
                    {part.text}
                  </Markdown>
                </Suspense>
              )}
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
          entering={live && text.length > 0}
          streaming={streaming}
          onRetry={onRetry}
          exportSlot={extras.exportSlot?.(message)}
          message={message}
          pin={extras.pin?.(message)}
        />
        {!streaming && text.length > 0 ? <AnswerActions text={text} /> : null}
      </MessageContent>
    </Message>
  );
}
