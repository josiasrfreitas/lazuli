"use client";

import { useChat } from "@ai-sdk/react";
import type { ChatModelId, ChatUIMessage } from "@lazuli/api";
import { Alert, AlertContent, AlertDescription, AlertTitle } from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { EmptyState } from "@lazuli/ui/components/empty-state";
import { Input } from "@lazuli/ui/components/input";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import { Switch } from "@lazuli/ui/components/switch";
import { DefaultChatTransport } from "ai";
import { useId, useState, type FormEvent, type ReactElement } from "react";

import { PageFrame } from "~/components/page-frame/page-frame";
import { trpc } from "~/lib/trpc";

import { labCopy } from "./copy";
import { EnrollmentsToolPart } from "./enrollments-part";
import { ChatUsageTable } from "./usage-table";

const transport = new DefaultChatTransport<ChatUIMessage>({ api: "/api/chat" });

/**
 * Test harness for the chat spike: message list, input and the enrollments tool part rendered as
 * a chart. Not product UI; the design workshop for the real Início happens in phase 4.
 */
export function ChatLabPage(): ReactElement {
  const status = trpc.chat.status.useQuery();
  return (
    <PageFrame context={labCopy.context} title={labCopy.title}>
      <div className="grid w-full max-w-4xl gap-6 pb-10">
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
}: {
  defaultModelId: ChatModelId;
  modelIds: ChatModelId[];
}): ReactElement {
  const utils = trpc.useUtils();
  const [settings, setSettings] = useState<LabSettings>({
    modelId: defaultModelId,
    simulateToolFailure: false,
  });
  const chat = useChat<ChatUIMessage>({
    transport,
    // The ledger row is written when the answer ends, so the usage table is read again then.
    onFinish: () => void utils.chat.usageByPersonDay.invalidate(),
  });
  const busy = chat.status === "submitted" || chat.status === "streaming";

  return (
    <section className="grid gap-4">
      <LabControls modelIds={modelIds} onChange={setSettings} settings={settings} />

      <div aria-live="polite" className="grid gap-4">
        {chat.messages.length === 0 ? <EmptyState title={labCopy.emptyConversation} /> : null}
        {chat.messages.map((message) => (
          <Message key={message.id} message={message} />
        ))}
        {chat.status === "submitted" ? (
          <p className="text-caption text-muted-foreground" role="status">
            {labCopy.thinking}
          </p>
        ) : null}
        {chat.error ? (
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
  onChange,
  settings,
}: {
  modelIds: ChatModelId[];
  onChange: (settings: LabSettings) => void;
  settings: LabSettings;
}): ReactElement {
  const failureId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <SegmentedControl
        aria-label={labCopy.model}
        onValueChange={(value) => {
          const modelId = modelIds.find((candidate) => candidate === value);
          if (modelId) onChange({ ...settings, modelId });
        }}
        size="sm"
        value={settings.modelId}
      >
        {modelIds.map((id) => (
          <SegmentedControlItem key={id} value={id}>
            {id}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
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

function QuestionForm({
  busy,
  onAsk,
  onStop,
}: {
  busy: boolean;
  onAsk: (text: string) => void;
  onStop: () => void;
}): ReactElement {
  const questionId = useId();
  const [question, setQuestion] = useState("");

  function ask(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const text = question.trim();
    if (text.length === 0 || busy) return;
    onAsk(text);
    setQuestion("");
  }

  return (
    <form className="flex items-end gap-2" onSubmit={ask}>
      <div className="grid min-w-0 flex-1 gap-1">
        <label className="text-caption font-medium text-foreground" htmlFor={questionId}>
          {labCopy.questionLabel}
        </label>
        <Input
          autoComplete="off"
          autoFocus
          id={questionId}
          maxLength={1000}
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
        <Button disabled={question.trim().length === 0} type="submit">
          {labCopy.ask}
        </Button>
      )}
    </form>
  );
}

function Message({ message }: { message: ChatUIMessage }): ReactElement {
  const fromUser = message.role === "user";
  return (
    <article className="grid gap-2">
      <h3 className="text-caption font-semibold text-muted-foreground">
        {fromUser ? labCopy.you : labCopy.assistant}
      </h3>
      {message.parts.map((part, index) => {
        const key = `${message.id}-${index}`;
        if (part.type === "text")
          return (
            <p className="text-body whitespace-pre-wrap text-foreground" key={key}>
              {part.text}
            </p>
          );
        if (part.type === "tool-enrollmentsByMonth")
          return <EnrollmentsToolPart key={key} part={part} />;
        return null;
      })}
    </article>
  );
}
