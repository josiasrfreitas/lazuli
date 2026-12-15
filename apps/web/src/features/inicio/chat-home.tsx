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
import { SquarePen, TriangleAlert } from "lucide-react";
import { useEffect, useRef, type ReactElement, type ReactNode } from "react";

import { useReachedLimit } from "~/features/chat-usage/chat-notice";

import motion from "../catalog-blocks/motion.module.css";
import { EnteringLimitNotice, ModelOptions } from "../chat-elements/chat-elements-page";
import type { ChatModelOption } from "../chat-elements/model-select";
import { PromptInput } from "../chat-elements/prompt-input";
import { useChatSession } from "../chat-elements/use-chat-session";
import { HomeTranscript, type AnswerExtras } from "./answer/home-transcript";
import { Greeting, ModelOptionsLoading, SuggestionList } from "./chat-opening";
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

function answering({ status }: Session): boolean {
  return status === "submitted" || status === "streaming";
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
  models: ChatModelOption[] | undefined;
}): ReactElement {
  const { settings, setSettings } = chat;
  const compact = chat.messages.length > 0;
  let options: ReactElement | undefined;
  if (models === undefined) options = <ModelOptionsLoading compact={compact} />;
  else if (configured && models.length > 0)
    options = (
      <ModelOptions
        compact={compact}
        models={models}
        onChange={(modelId) => setSettings({ ...settings, modelId })}
        showPrice={false}
        value={settings.modelId}
      />
    );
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
        busy={answering(chat)}
        compact={compact}
        onAsk={chat.ask}
        onStop={() => void chat.stop()}
        options={options}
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

function NewConversation({
  disabled,
  onStart,
}: {
  disabled: boolean;
  onStart: () => void;
}): ReactElement {
  return (
    <Button
      disabled={disabled}
      onClick={onStart}
      title={copyPt.inicioNewConversation}
      size="icon-sm"
      variant="ghost"
    >
      <SquarePen aria-hidden="true" />
      <span className="sr-only">{copyPt.inicioNewConversation}</span>
    </Button>
  );
}

type ChatGate = {
  reached: ReturnType<typeof useReachedLimit>;
  unconfigured: boolean;
  blocked: boolean;
};

/** Whether a question can be sent now, and what to say when it cannot. */
function useChatGate(waiting: boolean, configured: boolean): ChatGate {
  const reached = useReachedLimit();
  return {
    reached,
    unconfigured: !waiting && !configured,
    blocked: waiting || reached !== null || !configured,
  };
}

export function ChatHome({
  waiting = false,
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
  /** The server has not said yet how the chat stands: one can write, not send. */
  waiting?: boolean;
  name: string;
  personId: string;
  role: StaffRole;
  /** The simulated profile the page is drawn for; the session keeps its own copy for the server. */
  viewAs: ChatViewAsProfile;
  configured: boolean;
  defaultModelId: ChatModelId;
  /** Absent while they are still being read: their place is kept. */
  models: ChatModelOption[] | undefined;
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
  const chat = useChatSession({ defaultModelId, personId, models: models ?? [] });
  useSeed(chat.setMessages, seedMessages);
  const empty = chat.messages.length === 0;
  const { reached, unconfigured, blocked } = useChatGate(waiting, configured);

  const newConversation = <NewConversation disabled={empty} onStart={() => chat.restart()} />;

  // The composer keeps its place in the tree, so it keeps the focus when the first question turns
  // the empty state into a conversation (the same arrangement as the chat laboratory).
  const body = (
    <div className={styles.chat} data-companion={companion ? true : undefined}>
      <ChatTop chat={chat} configured={!unconfigured} extras={extras} name={name} />
      {reached ? <EnteringLimitNotice reached={reached} /> : null}
      {unconfigured && !empty ? <NotConfigured /> : null}
      <Composer blocked={blocked} chat={chat} configured={configured} models={models} />
      {empty ? (
        <div className={styles.emptyBottom}>
          <SuggestionList
            disabled={blocked || answering(chat)}
            waiting={waiting}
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
