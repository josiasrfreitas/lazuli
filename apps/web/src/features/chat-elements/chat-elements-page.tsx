"use client";

import type { ChatModelId } from "@lazuli/api";
import { Alert, AlertContent, AlertDescription, AlertTitle } from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { SquarePen } from "lucide-react";
import { useSyncExternalStore, type ReactElement, type ReactNode } from "react";

import { PageFrame } from "~/components/page-frame/page-frame";
import { labCopy } from "~/features/chat-lab/copy";
import {
  ChatLimitNotice,
  useReachedLimit,
  type ReachedLimit,
} from "~/features/chat-usage/chat-notice";
import { ChatUsageButton } from "~/features/chat-usage/usage-button";
import { trpc } from "~/lib/trpc";

import { elementsCopy } from "./copy";
import motion from "./motion.module.css";
import { LabControls } from "./lab-controls";
import { ModelSelect, modelPriceLabel, type ChatModelOption } from "./model-select";
import { PromptInput } from "./prompt-input";
import { Suggestions } from "./suggestions";
import { Transcript } from "./transcript";
import { UsageSheet } from "./usage-panel";
import { useChatSession } from "./use-chat-session";

function subscribeToNothing(): () => void {
  return () => {};
}

/** True in the browser after hydration: the stored conversation exists only there. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

/**
 * Trial of the shadcn/ui AI Elements patterns (Message, Bubble, Message Scroller, Trace, Input
 * Group) over the same `/api/chat` endpoint as the hand-built lab. Not product UI.
 */
export function ChatElementsPage({ personId }: { personId: string }): ReactElement {
  const status = trpc.chat.status.useQuery();
  const models = trpc.chat.models.useQuery();
  const hydrated = useHydrated();
  const failed = status.isError || models.isError;

  if (hydrated && status.data?.configured === true && models.data)
    return (
      <ChatLab
        defaultModelId={status.data.defaultModelId}
        models={models.data}
        systemAdmin={status.data.systemAdmin}
        personId={personId}
      />
    );
  return (
    <LabFrame>
      {failed ? (
        <Alert variant="destructive">
          <AlertContent>
            <AlertDescription>
              {status.isError ? labCopy.statusFailed : elementsCopy.modelsFailed}
            </AlertDescription>
          </AlertContent>
        </Alert>
      ) : null}
      {status.data?.configured === false ? (
        <Alert variant="warning">
          <AlertContent>
            <AlertTitle>{labCopy.notConfiguredTitle}</AlertTitle>
            <AlertDescription>{labCopy.notConfiguredDescription}</AlertDescription>
          </AlertContent>
        </Alert>
      ) : null}
    </LabFrame>
  );
}

/** The page frame: the header carries the lab controls; the body never scrolls as a whole. */
function LabFrame({
  actions,
  children,
}: {
  actions?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <PageFrame
      actions={actions}
      context={elementsCopy.context}
      scroll="contained"
      title={elementsCopy.title}
    >
      <div className="mx-auto flex h-full w-full max-w-3xl flex-col gap-3 pb-4">{children}</div>
    </PageFrame>
  );
}

function ChatLab({
  defaultModelId,
  systemAdmin,
  models,
  personId,
}: {
  defaultModelId: ChatModelId;
  systemAdmin: boolean;
  models: ChatModelOption[];
  personId: string;
}): ReactElement {
  const chat = useChatSession({ defaultModelId, personId, models });
  const { settings, setSettings } = chat;
  const busy = chat.status === "submitted" || chat.status === "streaming";
  const empty = chat.messages.length === 0;
  const ask = chat.ask;

  const reached = useReachedLimit();

  const composer = (
    <PromptInput
      blocked={reached !== null}
      busy={busy}
      onAsk={ask}
      onStop={() => void chat.stop()}
      options={
        <ModelOptions
          models={models}
          onChange={(modelId) => setSettings({ ...settings, modelId })}
          value={settings.modelId}
        />
      }
    />
  );

  return (
    <LabFrame
      actions={
        <>
          {systemAdmin ? <DeveloperActions chat={chat} /> : null}
          <Button disabled={empty} onClick={() => chat.restart()} size="sm" variant="secondary">
            <SquarePen aria-hidden="true" />
            {elementsCopy.newConversation}
          </Button>
        </>
      }
    >
      {/* The composer keeps its place in the tree, so it keeps the focus when the first question
          turns the empty state into a conversation. Empty, it sits in the middle. */}
      {empty ? (
        <div className="flex-1" />
      ) : (
        <div className="min-h-0 flex-1">
          <Transcript
            error={chat.error}
            messages={chat.messages}
            onRetry={() => void chat.regenerate({ body: chat.settings })}
            status={chat.status}
          />
        </div>
      )}
      {reached ? <EnteringLimitNotice reached={reached} /> : null}
      {composer}
      {empty ? (
        <div className="flex-1">
          <Suggestions onAsk={ask} />
        </div>
      ) : null}
    </LabFrame>
  );
}

function DeveloperActions({ chat }: { chat: ReturnType<typeof useChatSession> }): ReactElement {
  const { settings, setSettings } = chat;
  return (
    <>
      <LabControls
        onSimulateFailureChange={(simulateToolFailure) =>
          setSettings({ ...settings, simulateToolFailure })
        }
        onViewAsChange={(viewAs) => chat.restart(viewAs)}
        simulateFailure={settings.simulateToolFailure}
        viewAs={settings.viewAs}
      />
      <UsageSheet simulating={settings.viewAs !== "dev"} />
    </>
  );
}

/** The limit notice rises into place above the composer when a limit is reached. */
export function EnteringLimitNotice({ reached }: { reached: ReachedLimit }): ReactElement {
  return (
    <div className={motion.enter}>
      <ChatLimitNotice now={new Date()} reached={reached} />
    </div>
  );
}

/**
 * The composer's options: the person's weekly usage, the model and its relative price. Without
 * `showPrice` the price stays in the model's menu and tooltip only.
 */
export function ModelOptions({
  compact = false,
  models,
  onChange,
  showPrice = true,
  value,
}: {
  compact?: boolean;
  showPrice?: boolean;
  models: ChatModelOption[];
  onChange: (modelId: ChatModelId) => void;
  value: ChatModelId;
}): ReactElement {
  const selected = models.find((model) => model.id === value);
  return (
    <>
      <ChatUsageButton />
      <div className={compact ? "shrink-0" : "w-44 shrink-0"}>
        <ModelSelect compact={compact} models={models} onChange={onChange} value={value} />
      </div>
      {showPrice && selected ? (
        <span className="min-w-0 truncate">{modelPriceLabel(selected)}</span>
      ) : null}
    </>
  );
}
