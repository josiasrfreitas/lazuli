"use client";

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
import type { ReactElement } from "react";

import { labCopy } from "~/features/chat-lab/copy";
import { ChatRefusalNotice } from "~/features/chat-usage/chat-notice";
import { chatRefusalOf } from "~/features/chat-usage/refusal";

import { elementsCopy } from "./copy";
import { Markdown } from "./markdown";
import { AnswerActions } from "./message-actions";
import { EnrollmentsToolRow, RevenueToolRow } from "./tool-row";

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
                <Turn message={message} streaming={busy && message === lastMessage} />
              </MessageScrollerItem>
            ))}
            {status === "submitted" ? (
              <MessageScrollerItem>
                <Trace>
                  <TraceLine role="status" status="running">
                    <TraceIcon>
                      <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                    </TraceIcon>
                    <TraceTitle>{labCopy.thinking}</TraceTitle>
                  </TraceLine>
                </Trace>
              </MessageScrollerItem>
            ) : null}
            {refusal ? (
              <MessageScrollerItem>
                <ChatRefusalNotice now={new Date()} refusal={refusal} />
              </MessageScrollerItem>
            ) : null}
            {error && !refusal ? (
              <MessageScrollerItem>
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
              </MessageScrollerItem>
            ) : null}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton aria-label={elementsCopy.scrollToEnd} />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

function answerText(message: ChatUIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text.trim()] : []))
    .filter((text) => text.length > 0)
    .join("\n\n");
}

/** The person's question as a compact bubble on the right; the answer as flowing text. */
function Turn({
  message,
  streaming,
}: {
  message: ChatUIMessage;
  streaming: boolean;
}): ReactElement {
  if (message.role === "user")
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
  const text = answerText(message);
  return (
    <Message>
      <MessageContent>
        <MessageHeader className="sr-only">{labCopy.assistant}</MessageHeader>
        {message.parts.map((part, index) => {
          const key = `${message.id}-${index}`;
          if (part.type === "text")
            return (
              <Markdown key={key} streaming={streaming && part.state === "streaming"}>
                {part.text}
              </Markdown>
            );
          if (part.type === "tool-enrollmentsByMonth")
            return <EnrollmentsToolRow key={key} part={part} streaming={streaming} />;
          if (part.type === "tool-revenueByMonth")
            return <RevenueToolRow key={key} part={part} streaming={streaming} />;
          return null;
        })}
        {!streaming && text.length > 0 ? <AnswerActions text={text} /> : null}
      </MessageContent>
    </Message>
  );
}
