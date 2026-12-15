"use client";

import copyPt from "../../i18n/pt";
import type { ChatModelId, ChatUIMessage, ChatViewAsProfile } from "@lazuli/api";
import type { StaffRole } from "@lazuli/auth/roles";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowUpRight, Eye, EyeOff, SquarePen, TriangleAlert } from "lucide-react";
import { useEffect, useRef, type ReactElement, type ReactNode } from "react";

import { useReachedLimit } from "~/features/chat-usage/chat-notice";

import motion from "../catalog-blocks/motion.module.css";
import { EnteringLimitNotice, ModelOptions } from "../chat-elements/chat-elements-page";
import type { ChatModelOption } from "../chat-elements/model-select";
import { PromptInput } from "../chat-elements/prompt-input";
import { useChatSession } from "../chat-elements/use-chat-session";
import { HomeTranscript, type AnswerExtras } from "./answer/home-transcript";
import { moduleLabel, shownRole, suggestionsFor } from "./profile";
import styles from "./inicio.module.css";

/*
 * A1 · Início with chat (composition A, "Conversa ao centro"): one column at reading width. Empty,
 * it greets the person, holds the composer in the middle and offers questions for their profile;
 * once asked, the conversation scrolls above the composer docked at the bottom. The conversation is
 * the chat laboratory's tab session (`chat-elements/use-chat-session.ts`), unchanged: nothing is
 * kept beyond the tab, and changing the simulated profile starts it again.
 */

export type ChatFrameInput = {
  /** Changes the simulated profile; the conversation starts again, as in the chat laboratory. */
  restart: (viewAs?: ChatViewAsProfile) => void;
  newConversation: ReactNode;
  body: ReactNode;
};

function SuggestionCard({
  module,
  question,
  onAsk,
  disabled,
  editing,
}: {
  module: string;
  question: string;
  onAsk: (question: string) => void;
  /** While the chat cannot take a question (not configured, a limit reached). */
  disabled: boolean;
  /** Personalizing: the card shows and toggles whether it is kept. */
  editing?: { kept: boolean; onToggle: () => void } | undefined;
}): ReactElement {
  if (editing)
    return (
      <button
        aria-pressed={editing.kept}
        className={styles.suggestion}
        data-kept={editing.kept}
        onClick={editing.onToggle}
        type="button"
      >
        <span className={styles.suggestionModule}>{module}</span>
        <span className={styles.suggestionQuestion}>{question}</span>
        {editing.kept ? (
          <Eye aria-hidden="true" className={cn(styles.suggestionIcon, motion.swap)} key="on" />
        ) : (
          <EyeOff aria-hidden="true" className={cn(styles.suggestionIcon, motion.swap)} key="off" />
        )}
      </button>
    );
  return (
    <button
      className={styles.suggestion}
      disabled={disabled}
      onClick={() => onAsk(question)}
      type="button"
    >
      <span className={styles.suggestionModule}>{module}</span>
      <span className={styles.suggestionQuestion}>{question}</span>
      <ArrowUpRight aria-hidden="true" className={styles.suggestionIcon} />
    </button>
  );
}

export function Greeting({ name }: { name: string }): ReactElement {
  const first = name.trim().split(/\s+/u)[0];
  if (!first) return <h2 className={cn(styles.greeting, motion.enter)}>{copyPt.hello2}</h2>;
  const [before, after] = copyPt.inicioGreetingName.split("{0}");
  return (
    <h2 className={cn(styles.greeting, motion.enter)}>
      {before}
      <em>{first}</em>
      {after}
    </h2>
  );
}

export function NotConfigured(): ReactElement {
  return (
    <div className={motion.enter}>
      <Alert variant="warning">
        <AlertIcon>
          <TriangleAlert aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{copyPt.inicioChatNotConfiguredTitle}</AlertTitle>
          <AlertDescription>{copyPt.inicioChatNotConfiguredDetail}</AlertDescription>
        </AlertContent>
      </Alert>
    </div>
  );
}

type Session = ReturnType<typeof useChatSession>;

function SuggestionList({
  role,
  viewAs,
  disabled,
  onAsk,
  hidden,
  onToggle,
}: {
  role: StaffRole;
  viewAs: ChatViewAsProfile;
  disabled: boolean;
  onAsk: (question: string) => void;
  /** Suggestions the person dismissed (personalization). */
  hidden: readonly string[];
  /** Personalizing: every suggestion shows, each toggles whether it is kept. */
  onToggle?: ((item: string) => void) | undefined;
}): ReactElement | null {
  const suggestions = suggestionsFor(shownRole(role, viewAs)).filter(
    (suggestion) => onToggle !== undefined || !hidden.includes(suggestion.item),
  );
  if (suggestions.length === 0) return null;
  return (
    <ul
      aria-label={copyPt.inicioSuggestionsLabel}
      className={cn(styles.suggestions, motion.stagger)}
      key={viewAs}
    >
      {suggestions.map((suggestion) => (
        <li key={suggestion.question}>
          <SuggestionCard
            disabled={disabled}
            editing={
              onToggle
                ? {
                    kept: !hidden.includes(suggestion.item),
                    onToggle: () => onToggle(suggestion.item),
                  }
                : undefined
            }
            module={moduleLabel(suggestion.module)}
            onAsk={onAsk}
            question={suggestion.question}
          />
        </li>
      ))}
    </ul>
  );
}

/** Generous while the conversation is empty; a thin bar once it has begun. */
function Composer({
  chat,
  blocked,
  configured,
  models,
}: {
  chat: Session;
  blocked: boolean;
  configured: boolean;
  models: ChatModelOption[];
}): ReactElement {
  const { settings, setSettings } = chat;
  const compact = chat.messages.length > 0;
  return (
    <div
      className={cn(styles.composer, motion.enter)}
      data-compact={compact || undefined}
      onFocus={(event) => {
        if (!blocked && event.relatedTarget) warmAnswer();
      }}
      onInput={() => {
        if (!blocked) warmAnswer();
      }}
    >
      <PromptInput
        blocked={blocked}
        busy={chat.status === "submitted" || chat.status === "streaming"}
        compact={compact}
        onAsk={chat.ask}
        onStop={() => void chat.stop()}
        options={
          configured && models.length > 0 ? (
            <ModelOptions
              compact={compact}
              models={models}
              onChange={(modelId) => setSettings({ ...settings, modelId })}
              showPrice={false}
              value={settings.modelId}
            />
          ) : undefined
        }
      />
    </div>
  );
}

// The composer autofocuses on mount. Wait for user input or a subsequent focus
// before warming the renderers. A failed preload can be retried at render time.
let warming = false;
function warmAnswer(): void {
  if (warming) return;
  warming = true;
  void Promise.all([import("../chat-elements/markdown"), import("./answer/answer-chart")]).catch(
    () => {
      warming = false;
    },
  );
}

/** The greeting while the conversation is empty, the transcript once it has begun. */
function ChatTop({
  chat,
  name,
  configured,
  extras,
}: {
  chat: Session;
  name: string;
  configured: boolean;
  extras: AnswerExtras | undefined;
}): ReactElement {
  if (chat.messages.length === 0)
    return (
      <div className={styles.emptyTop}>
        <Greeting name={name} />
        <p className={cn(styles.lede, motion.enter)}>{copyPt.inicioChatLede}</p>
        {configured ? null : <NotConfigured />}
      </div>
    );
  return (
    <div className={styles.transcript}>
      <HomeTranscript
        error={chat.error}
        extras={extras}
        messages={chat.messages}
        onRetry={() => void chat.regenerate({ body: chat.settings })}
        status={chat.status}
      />
    </div>
  );
}

/** Hands a starting conversation to the chat once, on mount. */
function useSeed(
  setMessages: (messages: ChatUIMessage[]) => void,
  seed: ChatUIMessage[] | undefined,
): void {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !seed || seed.length === 0) return;
    done.current = true;
    setMessages(seed);
  }, [seed, setMessages]);
}

export function ChatHome({
  name,
  personId,
  role,
  viewAs,
  configured,
  defaultModelId,
  models,
  frame,
  extras,
  hiddenSuggestions = [],
  onToggleSuggestion,
  companion,
  seedMessages,
}: {
  name: string;
  personId: string;
  role: StaffRole;
  /** The simulated profile the page is drawn for; the session keeps its own copy for the server. */
  viewAs: ChatViewAsProfile;
  configured: boolean;
  defaultModelId: ChatModelId;
  models: ChatModelOption[];
  /** Draws the page frame around the conversation, with the session's own actions. */
  frame: (input: ChatFrameInput) => ReactElement;
  /** "Fixar no Início" and the spreadsheet of each answer. */
  extras?: AnswerExtras | undefined;
  hiddenSuggestions?: readonly string[];
  /** Personalizing: suggestions toggle instead of asking. */
  onToggleSuggestion?: ((item: string) => void) | undefined;
  /** What the empty page shows under the suggestions (pinned charts, the day's work, shortcuts). */
  companion?: ReactNode;
  /** Laboratory only: the conversation to start from (scenario or server-read answers). */
  seedMessages?: ChatUIMessage[] | undefined;
}): ReactElement {
  const chat = useChatSession({ defaultModelId, personId, models });
  useSeed(chat.setMessages, seedMessages);
  const empty = chat.messages.length === 0;
  const reached = useReachedLimit();
  const blocked = reached !== null || !configured;

  const newConversation = (
    <Button
      disabled={empty}
      onClick={() => chat.restart()}
      title={copyPt.inicioNewConversation}
      size="icon-sm"
      variant="ghost"
    >
      <SquarePen aria-hidden="true" />
      <span className="sr-only">{copyPt.inicioNewConversation}</span>
    </Button>
  );

  // The composer keeps its place in the tree, so it keeps the focus when the first question turns
  // the empty state into a conversation (the same arrangement as the chat laboratory).
  const body = (
    <div className={styles.chat} data-companion={companion ? true : undefined}>
      <ChatTop chat={chat} configured={configured} extras={extras} name={name} />
      {reached ? <EnteringLimitNotice reached={reached} /> : null}
      {configured || empty ? null : <NotConfigured />}
      <Composer blocked={blocked} chat={chat} configured={configured} models={models} />
      {empty ? (
        <div className={styles.emptyBottom}>
          <SuggestionList
            disabled={blocked || chat.status === "submitted" || chat.status === "streaming"}
            hidden={hiddenSuggestions}
            onToggle={onToggleSuggestion}
            onAsk={(question) => {
              warmAnswer();
              chat.ask(question);
            }}
            role={role}
            viewAs={viewAs}
          />
          {companion}
        </div>
      ) : null}
    </div>
  );
  return frame({ restart: chat.restart, newConversation, body });
}
