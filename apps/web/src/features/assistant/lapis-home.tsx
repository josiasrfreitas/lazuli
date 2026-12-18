"use client";

import type { ChatModelId } from "@lazuli/api";
import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";

import { trpc } from "~/lib/trpc";

import { EnteringLimitNotice, ModelOptions } from "../chat-elements/composer-options";
import { useReachedLimit } from "../chat-usage/chat-notice";
import { ChatUsageButton } from "../chat-usage/usage-button";
import { NotConfigured } from "../inicio/chat-home";
import { UsageLoading } from "../inicio/chat-opening";
import { AssistantHome } from "./assistant-home";
import type { AssistantEngine } from "./engine";
import { httpEngine } from "./http-engine";

/** The school's engine. Each answer may be the one that reaches the person's limit. */
function counted(engine: AssistantEngine, onAnswered: () => void): AssistantEngine {
  return {
    ...engine,
    async *answer(input, signal) {
      try {
        yield* engine.answer(input, signal);
      } finally {
        onAnswered();
      }
    },
  };
}

/** The person's week and, only for who the server lets choose, the model of the next question. */
function LapisOptions({
  choice,
  onChoose,
}: {
  choice: ChatModelId | undefined;
  onChoose: (model: ChatModelId) => void;
}): ReactElement {
  const usage = trpc.chat.myUsage.useQuery();
  const { data: status } = trpc.chat.status.useQuery();
  if (usage.isPending || !status) return <UsageLoading />;
  if (!status.lapisModels || !status.lapisModelId) return <ChatUsageButton />;
  return (
    <ModelOptions
      compact
      models={status.lapisModels}
      onChange={onChoose}
      showPrice={false}
      value={choice ?? status.lapisModelId}
    />
  );
}

/** The model chosen in this page, for as long as the server still offers it to this person. */
function useModelChoice(): [ChatModelId | undefined, (model: ChatModelId) => void] {
  const [chosen, choose] = useState<ChatModelId>();
  const { data: status } = trpc.chat.status.useQuery();
  return [status?.lapisModels?.find(({ id }) => id === chosen)?.id, choose];
}

/** Lápis in the Início, for who has it switched on, under the same limits as the other chat. */
export default function LapisHome({
  waiting,
  configured,
  ...home
}: Pick<ComponentProps<typeof AssistantHome>, "name" | "frame" | "subjects"> & {
  /** The server has not said yet how the chat stands: one can write, not send. */
  waiting: boolean;
  configured: boolean;
}): ReactElement {
  const utils = trpc.useUtils();
  const reached = useReachedLimit();
  const [model, chooseModel] = useModelChoice();
  const [engine] = useState(() =>
    counted(httpEngine("/api/assistente"), () => void utils.chat.invalidate()),
  );
  const unconfigured = !waiting && !configured;
  let notice: ReactNode = null;
  if (reached) notice = <EnteringLimitNotice reached={reached} />;
  else if (unconfigured) notice = <NotConfigured />;
  return (
    <AssistantHome
      {...home}
      blocked={waiting || unconfigured || reached !== null}
      engine={engine}
      notice={notice}
      model={model}
      options={<LapisOptions choice={model} onChoose={chooseModel} />}
    />
  );
}
