"use client";

import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { InvalidRequest, NoMetric, PermissionRefusal } from "../blocks/result-states";
import { Composer } from "../chat/composer";
import { SuggestionCard } from "../chat/suggestion";
import { StreamingText, TraceLine } from "../chat/transcript";
import { partProgress, type LiveTurn } from "../chat/use-chat-player";
import {
  ClearConversation,
  LimitNotice,
  useChatSurface,
  type ChatSurface,
} from "../chat/use-chat-surface";
import type { AnswerPart } from "../fixtures/chat";
import motion from "../motion.module.css";
import { PERSON, TODAY_LABEL, type AltProps } from "../shell-parts";
import styles from "./alt-b.module.css";
import { FrameB } from "./band-b";
import { ReportBlocks } from "./report-blocks";
import { AnalyticsB, FixedB } from "./views-b";

/*
 * Alternative B · "Relatório em faixas": Pendências is a band across the top; each question becomes
 * a section of a report, with the numbers in tiles and the chart beside its table; the composer
 * floats at the bottom of the report.
 */

function Card({
  part,
  chat,
}: {
  part: Exclude<AnswerPart, { kind: "text" | "blocks" }>;
  chat: ChatSurface;
}): ReactElement {
  if (part.kind === "refusal") return <PermissionRefusal dataName={part.dataName} />;
  if (part.kind === "invalid") return <InvalidRequest message={part.message} />;
  return <NoMetric nearby={part.nearby} onAsk={chat.ask} />;
}

function Part({
  part,
  shown,
  running,
  chat,
}: {
  part: AnswerPart;
  shown: number;
  running: boolean;
  chat: ChatSurface;
}): ReactElement | null {
  if (shown === 0) return null;
  if (part.kind === "text")
    return (
      <StreamingText className={styles.answer} running={running} shown={shown} text={part.text} />
    );
  if (part.kind === "blocks")
    return (
      <div className="grid gap-3">
        <TraceLine arriving={shown > 1} running={running} text={part.trace} />
        <ReportBlocks
          arrived={Math.max(shown - 1, 0)}
          blocks={part.blocks}
          results={part.results}
        />
      </div>
    );
  if (shown < 2) return <TraceLine running text="" />;
  return (
    <div className={cn(styles.answer, motion.enter)}>
      <Card chat={chat} part={part} />
    </div>
  );
}

function Section({ live, chat }: { live: LiveTurn; chat: ChatSurface }): ReactElement {
  const progress = partProgress({ turn: live.turn, step: live.step });
  return (
    <article aria-label={live.turn.question} className={cn(styles.section, motion.enter)}>
      <div className="grid gap-1">
        <p className={styles.eyebrow}>Você perguntou</p>
        <h2 className={styles.question}>{live.turn.question}</h2>
      </div>
      {live.turn.answer.map((part, index) => (
        <Part
          chat={chat}
          key={`${live.turn.id}-${index}`}
          part={part}
          running={(progress[index]?.running ?? false) && !live.stopped}
          shown={progress[index]?.shown ?? 0}
        />
      ))}
      {live.stopped ? (
        <p className="text-caption text-muted-foreground">Resposta interrompida.</p>
      ) : null}
    </article>
  );
}

function EmptyB({ chat }: { chat: ChatSurface }): ReactElement {
  const modules = [...new Set(chat.suggestions.map((suggestion) => suggestion.module))];
  return (
    <div className={styles.empty}>
      <h2 className={cn(styles.emptyTitle, motion.enter)}>
        O que você quer saber da escola, {PERSON}?
      </h2>
      <div className={cn(styles.areas, motion.stagger)}>
        {modules.map((module) => (
          <ul aria-label={module} className={styles.area} key={module}>
            {chat.suggestions
              .filter((suggestion) => suggestion.module === module)
              .map((suggestion) => (
                <li key={suggestion.question}>
                  <SuggestionCard module={module} onAsk={chat.ask} question={suggestion.question} />
                </li>
              ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

function ChatB(props: AltProps): ReactElement {
  const chat = useChatSurface({ scenario: props.state.chat, profile: props.state.profile });
  return (
    <FrameB
      {...props}
      actions={<ClearConversation chat={chat} />}
      context={TODAY_LABEL}
      title="Início"
    >
      <div className={styles.dockWrap}>
        <div className={cn(styles.scroll, "h-full")}>
          {chat.empty ? (
            <EmptyB chat={chat} />
          ) : (
            <div aria-busy={chat.busy} aria-label="Conversa" className={styles.report} role="log">
              {chat.turns.map((live) => (
                <Section chat={chat} key={live.turn.id} live={live} />
              ))}
            </div>
          )}
        </div>
        <div className={styles.dock}>
          {chat.limitReached ? <LimitNotice /> : null}
          <Composer {...chat.composer} autoFocus />
        </div>
      </div>
    </FrameB>
  );
}

export function AlternativeB(props: AltProps): ReactElement {
  if (props.state.surface === "chat") return <ChatB {...props} />;
  if (props.state.surface === "fixo") return <FixedB {...props} />;
  return <AnalyticsB {...props} />;
}
