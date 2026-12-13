"use client";

import { useChat } from "@ai-sdk/react";
import type { ChatModelId, ChatUIMessage, ChatViewAsProfile } from "@lazuli/api";
import {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Bubble } from "@lazuli/ui/components/bubble";
import { Button } from "@lazuli/ui/components/button";
import { EmptyState } from "@lazuli/ui/components/empty-state";
import { Message, MessageContent, MessageHeader } from "@lazuli/ui/components/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@lazuli/ui/components/message-scroller";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { Switch } from "@lazuli/ui/components/switch";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@lazuli/ui/components/trace";
import { DefaultChatTransport, type ChatStatus } from "ai";
import { LoaderCircle } from "lucide-react";
import { useId, useState, type ReactElement } from "react";

import { PageFrame } from "~/components/page-frame/page-frame";
import { labCopy } from "~/features/chat-lab/copy";
import { ChatUsageTable } from "~/features/chat-lab/usage-table";
import { trpc } from "~/lib/trpc";

import { elementsCopy } from "./copy";
import { Markdown } from "./markdown";
import { ModelSelect, modelPriceLabel, type ChatModelOption } from "./model-select";
import { PromptInput } from "./prompt-input";
import { EnrollmentsToolRow, RevenueToolRow } from "./tool-row";
import { ChatUsageTotals } from "./usage-totals";

const transport = new DefaultChatTransport<ChatUIMessage>({ api: "/api/chat" });

type LabSettings = {
  modelId: ChatModelId;
  simulateToolFailure: boolean;
  /** Simulated profile; the server honours it only for a SYSTEM_ADMIN and only to reduce access. */
  viewAs: ChatViewAsProfile;
};

const VIEW_AS_ITEMS = Object.entries(elementsCopy.viewAsProfiles).map(([value, label]) => ({
  label,
  value,
}));

function isViewAsProfile(value: string): value is ChatViewAsProfile {
  return Object.hasOwn(elementsCopy.viewAsProfiles, value);
}

/**
 * Trial of the shadcn/ui AI Elements patterns (Chat, Message, Prompt Input, Tool) over the same
 * `/api/chat` endpoint as the hand-built lab. Not product UI.
 */
export function ChatElementsPage(): ReactElement {
  const status = trpc.chat.status.useQuery();
  const models = trpc.chat.models.useQuery();
  return (
    <PageFrame context={elementsCopy.context} title={elementsCopy.title}>
      <div className="mx-auto h-full w-full max-w-5xl">
        {/* The chat takes most of the first screen; the usage heading shows below it and the page scrolls. */}
        <div className="mx-auto flex h-5/6 min-h-96 w-full max-w-3xl flex-col gap-3">
          {status.isError || models.isError ? (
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
          {status.data?.configured === true && models.data ? (
            <Conversation defaultModelId={status.data.defaultModelId} models={models.data} />
          ) : null}
        </div>
        <section className="mt-8 grid gap-4 pb-10">
          <h2 className="text-control font-semibold text-heading">{elementsCopy.usageHeading}</h2>
          <div className="grid gap-2">
            <h3 className="text-caption font-semibold text-muted-foreground">
              {elementsCopy.totalsTitle}
            </h3>
            <ChatUsageTotals />
          </div>
          <div className="grid gap-2">
            <h3 className="text-caption font-semibold text-muted-foreground">
              {labCopy.usageTitle}
            </h3>
            <ChatUsageTable />
          </div>
        </section>
      </div>
    </PageFrame>
  );
}

function Conversation({
  defaultModelId,
  models,
}: {
  defaultModelId: ChatModelId;
  models: ChatModelOption[];
}): ReactElement {
  const utils = trpc.useUtils();
  // Kept here, above the questions, so the choice lasts for the whole visit.
  const [settings, setSettings] = useState<LabSettings>({
    modelId: defaultModelId,
    simulateToolFailure: false,
    viewAs: "dev",
  });
  const chat = useChat<ChatUIMessage>({
    transport,
    // The ledger row is written when the answer ends, so both usage tables are read again then.
    onFinish: () => {
      void utils.chat.usageByPersonDay.invalidate();
      void utils.chat.usageByPerson.invalidate();
    },
  });
  const busy = chat.status === "submitted" || chat.status === "streaming";
  const selected = models.find((model) => model.id === settings.modelId);

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      <LabControls onChange={setSettings} settings={settings} />
      <div className="min-h-0 flex-1">
        {chat.messages.length === 0 ? (
          <EmptyState className="h-full" title={labCopy.emptyConversation} />
        ) : (
          <Transcript
            error={chat.error}
            messages={chat.messages}
            onRetry={() => void chat.regenerate({ body: settings })}
            status={chat.status}
          />
        )}
      </div>
      <PromptInput
        busy={busy}
        onAsk={(text) => void chat.sendMessage({ text }, { body: settings })}
        onStop={() => void chat.stop()}
        options={
          <>
            <div className="w-44 shrink-0">
              <ModelSelect
                models={models}
                onChange={(modelId) => setSettings({ ...settings, modelId })}
                value={settings.modelId}
              />
            </div>
            {selected ? (
              <span className="min-w-0 truncate">{modelPriceLabel(selected)}</span>
            ) : null}
          </>
        }
      />
    </section>
  );
}

function Transcript({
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
            {error ? (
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
  return (
    <Message>
      <MessageContent>
        <MessageHeader>{labCopy.assistant}</MessageHeader>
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
      </MessageContent>
    </Message>
  );
}

/** Lab-only switches: the simulated profile and the tool failure. Neither is product UI. */
function LabControls({
  onChange,
  settings,
}: {
  onChange: (settings: LabSettings) => void;
  settings: LabSettings;
}): ReactElement {
  const failureId = useId();
  const viewAsId = useId();
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-6 gap-y-2">
      <div className="flex items-center gap-2">
        <span className="text-caption text-foreground" id={viewAsId}>
          {elementsCopy.viewAs}
        </span>
        <div className="w-40">
          <Select<string>
            items={VIEW_AS_ITEMS}
            onValueChange={(viewAs) => {
              if (viewAs !== null && isViewAsProfile(viewAs)) onChange({ ...settings, viewAs });
            }}
            value={settings.viewAs}
          >
            <SelectTrigger aria-labelledby={viewAsId} size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {VIEW_AS_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-caption text-foreground" htmlFor={failureId}>
        <Switch
          checked={settings.simulateToolFailure}
          id={failureId}
          onCheckedChange={(simulateToolFailure) => onChange({ ...settings, simulateToolFailure })}
        />
        {labCopy.simulateFailure}
      </label>
    </div>
  );
}
