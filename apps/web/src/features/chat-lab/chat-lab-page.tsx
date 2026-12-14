"use client";

import { useChat } from "@ai-sdk/react";
import { ChatProgress } from "../chat-elements/chat-progress";
import type { ReadProgress } from "../chat-elements/catalog-answer";
import type { ChatModelId, ChatUIMessage } from "@lazuli/api";
import { Alert, AlertContent, AlertDescription, AlertTitle } from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { EmptyState } from "@lazuli/ui/components/empty-state";
import { Textarea } from "@lazuli/ui/components/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { modelLabel } from "../chat-elements/model-select";
import { Switch } from "@lazuli/ui/components/switch";
import { transport } from "../chat-usage/transport";
import { useId, useState, type FormEvent, type ReactElement } from "react";

import { PageFrame } from "~/components/page-frame/page-frame";
import { trpc } from "~/lib/trpc";

import { QuestionLimit, submitOnEnter, useQuestionField } from "../chat-elements/question-limit";
import { labCopy } from "./copy";
import { CatalogAnswer, fixedReply, readFailed } from "../chat-elements/catalog-answer";
import { ChatUsageTable } from "./usage-table";

/**
 * The original laboratory shares the catalog answer renderer with AI Elements.
 */
export function ChatLabPage(): ReactElement {
  const status = trpc.chat.status.useQuery();
  return (
    <PageFrame context={labCopy.context} title={labCopy.title}>
      <div className="grid w-full min-w-0 grid-cols-1 max-w-4xl gap-6 pb-10">
        {status.isError ? (
          <Alert variant="destructive">
            <AlertContent>
              <AlertDescription>{labCopy.statusFailed}</AlertDescription>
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
        {status.data?.configured === true ? (
          <Conversation
            defaultModelId={status.data.defaultModelId}
            modelIds={status.data.modelIds}
            unavailable={status.data.unavailableModelIds}
          />
        ) : null}
        <section className="grid gap-2">
          <h2 className="text-control font-semibold text-heading">{labCopy.usageTitle}</h2>
          <ChatUsageTable />
        </section>
      </div>
    </PageFrame>
  );
}

type LabSettings = { modelId: ChatModelId; simulateToolFailure: boolean };

function Conversation({
  defaultModelId,
  modelIds,
  unavailable,
}: {
  defaultModelId: ChatModelId;
  modelIds: ChatModelId[];
  unavailable: ChatModelId[];
}): ReactElement {
  const utils = trpc.useUtils();
  const [selection, setSettings] = useState<LabSettings>({
    modelId: defaultModelId,
    simulateToolFailure: false,
  });
  const settings =
    unavailable.includes(selection.modelId) || !modelIds.includes(selection.modelId)
      ? { ...selection, modelId: defaultModelId }
      : selection;
  const chat = useChat<ChatUIMessage>({
    transport,
    // The ledger row is written when the answer ends, so the usage table is read again then.
    onFinish: () => void utils.chat.invalidate(),
  });
  const busy = chat.status === "submitted" || chat.status === "streaming";

  return (
    <section className="grid min-w-0 grid-cols-1 gap-4">
      <LabControls
        unavailable={unavailable}
        modelIds={modelIds}
        onChange={setSettings}
        settings={settings}
      />

      <div aria-live="polite" className="grid min-w-0 grid-cols-1 gap-4">
        {chat.messages.length === 0 ? <EmptyState title={labCopy.emptyConversation} /> : null}
        {chat.messages.map((message) => (
          <LabMessage
            key={message.id}
            message={message}
            streaming={busy && message === chat.messages.at(-1)}
            onRetry={
              !busy && message === chat.messages.at(-1)
                ? () => void chat.regenerate({ body: settings })
                : undefined
            }
          />
        ))}
        {chat.status === "submitted" ? <ChatProgress /> : null}
        {chat.error && !readFailed(chat.messages.at(-1)) ? (
          <Alert variant="destructive">
            <AlertContent>
              <AlertTitle>{labCopy.requestFailed}</AlertTitle>
              <AlertDescription>{chat.error.message}</AlertDescription>
            </AlertContent>
          </Alert>
        ) : null}
      </div>

      <QuestionForm
        busy={busy}
        onAsk={(text) => void chat.sendMessage({ text }, { body: settings })}
        onStop={() => void chat.stop()}
      />
    </section>
  );
}

function LabControls({
  modelIds,
  unavailable,
  onChange,
  settings,
}: {
  modelIds: ChatModelId[];
  unavailable: ChatModelId[];
  onChange: (settings: LabSettings) => void;
  settings: LabSettings;
}): ReactElement {
  const failureId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <Select<ChatModelId>
        items={modelIds.map((id) => ({
          value: id,
          label: modelLabel(id, unavailable.includes(id)),
        }))}
        value={settings.modelId}
        onValueChange={(modelId) => {
          if (modelId) onChange({ ...settings, modelId });
        }}
      >
        <SelectTrigger aria-label={labCopy.model} size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {modelIds.map((id) => (
            <SelectItem
              disabled={unavailable.includes(id)}
              key={id}
              value={id}
              label={modelLabel(id, unavailable.includes(id))}
            >
              {modelLabel(id, unavailable.includes(id))}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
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

export function QuestionForm({
  busy,
  onAsk,
  onStop,
}: {
  busy: boolean;
  onAsk: (text: string) => void;
  onStop: () => void;
}): ReactElement {
  const questionId = useId();
  const { question, setQuestion, text, overLimit, limitId } = useQuestionField();

  function ask(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!text || busy) return;
    onAsk(text);
    setQuestion("");
  }

  return (
    <form className="grid gap-1" onSubmit={ask}>
      <div className="flex items-end gap-2">
        <div className="grid min-w-0 flex-1 gap-1">
          <label className="text-caption font-medium text-foreground" htmlFor={questionId}>
            {labCopy.questionLabel}
          </label>
          <Textarea
            autoComplete="off"
            autoFocus
            aria-describedby={overLimit ? limitId : undefined}
            invalid={overLimit}
            onKeyDown={submitOnEnter}
            size="sm"
            id={questionId}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={labCopy.questionPlaceholder}
            value={question}
          />
        </div>
        {busy ? (
          <Button onClick={onStop} type="button" variant="secondary">
            {labCopy.stop}
          </Button>
        ) : (
          <Button disabled={!text} type="submit">
            {labCopy.ask}
          </Button>
        )}
      </div>
      <QuestionLimit id={limitId} active={overLimit} />
    </form>
  );
}

export function LabMessage({
  message,
  ...progress
}: { message: ChatUIMessage } & ReadProgress): ReactElement {
  const fixed = fixedReply(message);
  const fromUser = message.role === "user";
  return (
    <article className="grid min-w-0 grid-cols-1 gap-2">
      <h3 className="text-caption font-semibold text-muted-foreground">
        {fromUser ? labCopy.you : labCopy.assistant}
      </h3>
      {message.parts.map((part, index) => {
        const key = `${message.id}-${index}`;
        if (fixed) return null;
        if (part.type === "text")
          return (
            <p className="text-body whitespace-pre-wrap text-foreground" key={key}>
              {part.text}
            </p>
          );
        return null;
      })}
      <CatalogAnswer message={message} {...progress} />
    </article>
  );
}
