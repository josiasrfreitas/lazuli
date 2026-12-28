"use client";

import type { AnswerFailure } from "@lazuli/api";
import { Bubble } from "@lazuli/ui/components/bubble";
import { Message, MessageContent, MessageHeader } from "@lazuli/ui/components/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@lazuli/ui/components/message-scroller";
import { cn } from "@lazuli/ui/lib/utils";
import { lazy, Suspense, useContext, useEffect, useState, type ReactElement } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";
import { labCopy } from "../chat-lab/copy";
import { AnswerActions } from "../chat-elements/message-actions";
import { modelLabel } from "../chat-elements/model-select";
import { TechnicalDetails } from "./technical-details";
import styles from "./assistant.module.css";
import { ChartPart } from "./chart-part";
import { HiddenTerms } from "./hidden-terms";
import { LapisMark, type LapisPose } from "./lapis-mark";
import { Notice, PartBoundary } from "./part-frame";
import { TablePart } from "./table-part";
import { turnText, type Progress, type Turn, type TurnPart } from "./turn";
import { AssistantSource } from "./use-result";

const Markdown = lazy(() =>
  import("../chat-elements/markdown").then((module) => ({ default: module.Markdown })),
);

/** After this long without words, the wait is acknowledged. */
const SLOW_MS = 10_000;

function progressText(progress: Progress): string {
  if (progress.step === "reading")
    return formatMessage(copyPt.chatReading, progress.subject ?? copyPt.assistantAnySubject);
  return progress.step === "calculating" ? copyPt.assistantCalculating : copyPt.chatUnderstanding;
}

/** What is being done right now, as the engine reports it; never a guess about how long is left. */
function Waiting({ progress }: { progress: Progress }): ReactElement {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  const text = progressText(progress);
  return (
    <div className={cn(styles.waiting, motion.fade)} role="status">
      <p className={styles.progress}>
        <span className={motion.fade} key={text}>
          {text}
        </span>
      </p>
      {slow ? <p className={cn(styles.slow, motion.enter)}>{copyPt.assistantSlow}</p> : null}
    </div>
  );
}

function TextPart({ text, streaming }: { text: string; streaming: boolean }): ReactElement {
  return (
    <Suspense
      fallback={<div className="min-w-0 whitespace-pre-wrap text-body text-foreground">{text}</div>}
    >
      <Markdown streaming={streaming}>{text}</Markdown>
    </Suspense>
  );
}

function failureOf(part: TurnPart): string {
  if (part.type === "chart") return copyPt.assistantChartFailed;
  return part.type === "table" ? copyPt.assistantTableFailed : copyPt.assistantPartFailed;
}

function PartView({ part, streaming }: { part: TurnPart; streaming: boolean }): ReactElement {
  switch (part.type) {
    case "text": {
      return <TextPart streaming={streaming} text={part.text} />;
    }
    case "chart": {
      return <ChartPart part={part} />;
    }
    case "table": {
      return <TablePart part={part} />;
    }
    case "omitted": {
      return <Notice message={failureOf(part)} />;
    }
  }
}

/** What helps after an answer that did not finish: the same question, or another conversation. */
type Remedy = "retry" | "restart" | null;

const FAILURES: Record<AnswerFailure, { message: string; remedy: Remedy }> = {
  failed: { message: copyPt.assistantFailed, remedy: "retry" },
  gone: { message: copyPt.assistantFailed, remedy: "retry" },
  connection: { message: copyPt.assistantConnection, remedy: "retry" },
  busy: { message: copyPt.assistantBusy, remedy: "retry" },
  running: { message: copyPt.assistantRunning, remedy: "retry" },
  expired: { message: copyPt.assistantExpired, remedy: "restart" },
  size: { message: copyPt.assistantSize, remedy: "restart" },
  budget: { message: copyPt.assistantBudget, remedy: null },
  names_unavailable: { message: copyPt.assistantNamesUnavailable, remedy: "retry" },
  release_refused: { message: copyPt.assistantReleaseRefused, remedy: null },
  sources: { message: copyPt.assistantNoSubject, remedy: null },
};

function endOf({ status, failure }: Turn): { message: string; remedy: Remedy; broken: boolean } {
  if (status === "stopped")
    return { message: copyPt.assistantStopped, remedy: "retry", broken: false };
  const reason = failure?.reason ?? "failed";
  const end = { ...FAILURES[reason], broken: reason === "failed" || reason === "connection" };
  return reason === "busy" && failure?.retryAfterSeconds !== undefined
    ? { ...end, message: formatMessage(copyPt.assistantBusyIn, failure.retryAfterSeconds) }
    : end;
}

/** Why the answer ended early. Only what broke is drawn as an error; a limit is just said. */
function Ending({
  turn,
  landing,
  onRetry,
}: {
  turn: Turn;
  landing: boolean;
  onRetry: (() => void) | undefined;
}): ReactElement {
  const restart = useContext(AssistantSource)?.restart;
  const { message, remedy, broken } = endOf(turn);
  const restarts = remedy === "restart";
  return (
    <Notice
      failed={broken}
      message={message}
      onRetry={onRetry && remedy ? (restarts ? restart : onRetry) : undefined}
      retryDisabled={landing}
      retryLabel={restarts ? copyPt.inicioNewConversation : undefined}
    />
  );
}

function poseOf(turn: Turn): LapisPose {
  if (turn.status === "failed") return "lost";
  if (turn.status !== "running") return "idle";
  return turn.progress ? "thinking" : "answering";
}

function Answer({
  turn,
  landing,
  onRetry,
}: {
  turn: Turn;
  landing: boolean;
  onRetry: (() => void) | undefined;
}): ReactElement {
  const running = turn.status === "running";
  const text = turnText(turn);
  const last = turn.parts.at(-1);
  return (
    <Message>
      <MessageContent>
        <div className={cn(styles.byline, motion.enter)}>
          <LapisMark pose={poseOf(turn)} />
          {copyPt.assistantName}
          {turn.model ? (
            <span className={cn("text-caption text-muted-foreground", motion.fade)}>
              {modelLabel(turn.model)}
            </span>
          ) : null}
        </div>
        {turn.parts.map((part) => (
          <div className={cn("min-w-0", motion.enter)} key={part.position}>
            <PartBoundary message={failureOf(part)}>
              <PartView part={part} streaming={running && part === last && !turn.progress} />
            </PartBoundary>
          </div>
        ))}
        {running && turn.progress ? <Waiting progress={turn.progress} /> : null}
        {turn.status === "stopped" || turn.status === "failed" ? (
          <Ending landing={landing} onRetry={onRetry} turn={turn} />
        ) : null}
        {!running && text.length > 0 ? <AnswerActions text={text} /> : null}
        {!running && turn.details ? <TechnicalDetails details={turn.details} /> : null}
      </MessageContent>
    </Message>
  );
}

function Question({
  turn,
  onRelease,
}: {
  turn: Turn;
  onRelease: ((text: string) => void) | undefined;
}): ReactElement {
  return (
    <div className={motion.enter}>
      <Message align="end">
        <MessageContent>
          <MessageHeader className="sr-only">{labCopy.you}</MessageHeader>
          <Bubble align="end">{turn.question}</Bubble>
          {turn.hidden.length > 0 ? (
            <HiddenTerms onRelease={onRelease} terms={turn.hidden} />
          ) : null}
        </MessageContent>
      </Message>
    </div>
  );
}

/** The conversation: the only part of the page that scrolls, as in the chat of the Início. */
export function AssistantTranscript({
  turns,
  landing,
  onRetry,
  onRelease,
}: {
  turns: readonly Turn[];
  /** The conversation is on its way out: it can be read, not asked again. */
  landing: boolean;
  onRetry: () => void;
  onRelease: (text: string) => void;
}): ReactElement {
  const busy = turns.at(-1)?.status === "running";
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller>
        <MessageScrollerViewport aria-label={copyPt.chatElementsConversationLabel}>
          <MessageScrollerContent aria-busy={busy}>
            {turns.flatMap((turn, index) => [
              <MessageScrollerItem key={`${turn.id}-question`} messageId={turn.id} scrollAnchor>
                <Question
                  onRelease={
                    index === turns.length - 1 && !busy && !landing ? onRelease : undefined
                  }
                  turn={turn}
                />
              </MessageScrollerItem>,
              <MessageScrollerItem key={`${turn.id}-answer`} messageId={`${turn.id}-answer`}>
                <Answer
                  landing={landing}
                  onRetry={index === turns.length - 1 ? onRetry : undefined}
                  turn={turn}
                />
              </MessageScrollerItem>,
            ])}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton aria-label={copyPt.chatElementsScrollToEnd} />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}
