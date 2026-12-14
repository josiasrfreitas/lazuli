"use client";

import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { ClearConversation, LimitNotice, useChatSurface } from "../chat/use-chat-surface";
import { Composer } from "../chat/composer";
import { SuggestionCard } from "../chat/suggestion";
import { inlineBlocks, TurnView } from "../chat/transcript";
import motion from "../motion.module.css";
import { PERSON, TODAY_LABEL, type AltProps } from "../shell-parts";
import styles from "./alt-a.module.css";
import { FrameA } from "./frame-a";
import { AnalyticsA, FixedA } from "./views-a";

/*
 * Alternative A · "Conversa ao centro": the chat is a single centred column, like a conversation
 * app; Pendências is a side panel opened from the header. Without chat, the same column frame holds
 * a grid of fixed views.
 */

const renderBlocks = inlineBlocks({ chart: "md", stat: "md" });

function ChatA(props: AltProps): ReactElement {
  const chat = useChatSurface({ scenario: props.state.chat, profile: props.state.profile });
  const composer = <Composer {...chat.composer} autoFocus />;
  return (
    <FrameA
      {...props}
      actions={<ClearConversation chat={chat} />}
      context={TODAY_LABEL}
      title="Início"
    >
      <div className={styles.scroll}>
        <div className={cn(styles.column, chat.empty && "h-full")}>
          {chat.empty ? (
            <div className={styles.empty}>
              <h2 className={cn(styles.greeting, motion.enter)}>
                Olá, <em>{PERSON}</em>.
              </h2>
              <p className={cn(styles.lede, motion.enter)}>
                Pergunte sobre a operação da escola. A resposta vem com os números e o gráfico.
              </p>
              {composer}
              <ul
                aria-label="Sugestões de pergunta"
                className={cn(styles.suggestions, motion.stagger)}
              >
                {chat.suggestions.map((suggestion) => (
                  <li key={suggestion.question}>
                    <SuggestionCard
                      module={suggestion.module}
                      onAsk={chat.ask}
                      question={suggestion.question}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div
              aria-busy={chat.busy}
              aria-label="Conversa"
              className={styles.transcript}
              role="log"
            >
              {chat.turns.map((live) => (
                <TurnView
                  key={live.turn.id}
                  live={live}
                  onAsk={chat.ask}
                  renderBlocks={renderBlocks}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {chat.empty ? null : (
        <div className={styles.column}>
          <div className={styles.dock}>
            {chat.limitReached ? <LimitNotice /> : null}
            {composer}
          </div>
        </div>
      )}
    </FrameA>
  );
}

export function AlternativeA(props: AltProps): ReactElement {
  if (props.state.surface === "chat") return <ChatA {...props} />;
  if (props.state.surface === "fixo") return <FixedA {...props} />;
  return <AnalyticsA {...props} />;
}
