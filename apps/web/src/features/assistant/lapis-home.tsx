"use client";

import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";

import { trpc } from "~/lib/trpc";

import { EnteringLimitNotice, ModelOptions } from "../chat-elements/composer-options";
import { useReachedLimit } from "../chat-usage/chat-notice";
import { ChatUsageButton } from "../chat-usage/usage-button";
import { NotConfigured } from "../inicio/chat-home";
import { UsageLoading } from "../inicio/chat-opening";
import { AssistantHome } from "./assistant-home";
import { EffortSelect } from "./effort-select";
import type { AssistantEngine, Choice } from "./engine";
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

type Chosen = Required<Choice>;

/** The person's week and, only for who the server lets choose, who answers the next question. */
function LapisOptions({
  chosen,
  onChoose,
}: {
  chosen: Chosen | undefined;
  onChoose: (choice: Choice) => void;
}): ReactElement {
  const usage = trpc.chat.myUsage.useQuery();
  const { data: status } = trpc.chat.status.useQuery();
  if (usage.isPending || !status) return <UsageLoading />;
  if (!status.lapisModels || !chosen?.model || !chosen.effort) return <ChatUsageButton />;
  return (
    <>
      <ModelOptions
        compact
        models={status.lapisModels}
        onChange={(model) => onChoose({ model })}
        showPrice={false}
        value={chosen.model}
      />
      <EffortSelect
        onChange={(effort) => onChoose({ model: chosen.model, effort })}
        value={chosen.effort}
      />
    </>
  );
}

/**
 * Who answers the next question, for as long as the server still offers it to this person. A
 * model starts at its usual effort, so changing the model also lets the effort go.
 */
function useChoice(): [Chosen | undefined, (choice: Choice) => void] {
  const [choice, choose] = useState<Choice>({});
  const { data: status } = trpc.chat.status.useQuery();
  const offered = status?.lapisModels;
  const kept = offered?.find(({ id }) => id === choice.model);
  const model = kept ?? offered?.find(({ id }) => id === status?.lapisModelId);
  if (!model) return [undefined, choose];
  return [{ model: model.id, effort: (kept && choice.effort) ?? model.effort }, choose];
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
  const [chosen, choose] = useChoice();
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
      choice={chosen}
      options={<LapisOptions chosen={chosen} onChoose={choose} />}
    />
  );
}
