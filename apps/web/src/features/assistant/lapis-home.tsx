"use client";

import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";

import { trpc } from "~/lib/trpc";

import { EnteringLimitNotice } from "../chat-elements/chat-elements-page";
import { useReachedLimit } from "../chat-usage/chat-notice";
import { NotConfigured } from "../inicio/chat-home";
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
    />
  );
}
