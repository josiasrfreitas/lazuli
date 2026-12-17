"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";

import { trpc } from "~/lib/trpc";

import motion from "../catalog-blocks/motion.module.css";
import { EnteringLimitNotice } from "../chat-elements/chat-elements-page";
import { modelLabel } from "../chat-elements/model-select";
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

/**
 * The person's week and, only for who the server names it to, the model that answers. There is
 * nothing to choose: Lápis runs on one model.
 */
function LapisOptions(): ReactElement {
  const usage = trpc.chat.myUsage.useQuery();
  const { data: status } = trpc.chat.status.useQuery();
  if (usage.isPending || !status) return <UsageLoading />;
  return (
    <>
      <ChatUsageButton />
      {status.lapisModelId ? (
        <span className={cn("min-w-0 truncate", motion.fade)}>
          {modelLabel(status.lapisModelId)}
        </span>
      ) : null}
    </>
  );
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
  const [engine] = useState(() =>
    counted(httpEngine("/api/assistente"), () => void utils.chat.myUsage.invalidate()),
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
      options={<LapisOptions />}
    />
  );
}
