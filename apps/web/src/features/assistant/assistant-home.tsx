"use client";

import type { ChatModelId } from "@lazuli/api";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowUpRight, SquarePen } from "lucide-react";
import { useMemo, type ReactElement, type ReactNode } from "react";

import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";
import { PromptInput } from "../chat-elements/prompt-input";
import { Greeting } from "../inicio/chat-opening";
import home from "../inicio/inicio.module.css";
import styles from "./assistant.module.css";
import type { AssistantEngine } from "./engine";
import { LapisMark } from "./lapis-mark";
import { suggestionsFor } from "./suggestions";
import { AssistantTranscript } from "./transcript";
import { useAssistant } from "./use-assistant";
import { AssistantSource } from "./use-result";

/*
 * Lápis in the Início: the place and the composition of today's chat (`inicio/chat-home.tsx`),
 * over an engine that answers in parts. It takes the same `frame`, so switching a person from one
 * to the other changes which of the two is mounted and nothing around it.
 */

function Examples({
  questions,
  disabled,
  onAsk,
}: {
  questions: readonly string[];
  disabled: boolean;
  onAsk: (question: string) => void;
}): ReactElement {
  return (
    <ul aria-label={copyPt.assistantExamples} className={cn(styles.examples, motion.stagger)}>
      {questions.map((question) => (
        <li key={question}>
          <button
            className={styles.example}
            disabled={disabled}
            onClick={() => onAsk(question)}
            type="button"
          >
            {question}
            <ArrowUpRight aria-hidden="true" className={styles.exampleIcon} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Opening({ name }: { name: string }): ReactElement {
  return (
    <div className={home.emptyTop}>
      <div className={cn(styles.hello, motion.enter)}>
        <LapisMark size="lg" />
        <Greeting name={name} />
      </div>
      <p className={cn(home.lede, motion.enter)}>{copyPt.assistantIntro}</p>
    </div>
  );
}

function NewConversation({
  disabled,
  onClick,
}: {
  disabled: boolean;
  onClick: () => void;
}): ReactElement {
  return (
    <Button
      disabled={disabled}
      onClick={onClick}
      size="icon-sm"
      title={copyPt.inicioNewConversation}
      variant="ghost"
    >
      <SquarePen aria-hidden="true" />
      <span className="sr-only">{copyPt.inicioNewConversation}</span>
    </Button>
  );
}

export function AssistantHome({
  engine,
  name,
  subjects,
  blocked = false,
  notice,
  options,
  model,
  frame,
}: {
  engine: AssistantEngine;
  name: string;
  /** What the server says this person can ask about: only those questions are offered. */
  subjects: readonly string[];
  /** Nothing can be asked now: one can still write, and read what is here. */
  blocked?: boolean;
  /** Why, when there is something to say. It stands right above the composer. */
  notice?: ReactNode;
  /** What the composer shows beside its action. */
  options?: ReactNode;
  /** Answers the next question; left out, the server uses its own. */
  model?: ChatModelId | undefined;
  /** Draws the page around the conversation, with its own action. */
  frame: (input: { newConversation: ReactNode; body: ReactNode }) => ReactElement;
}): ReactElement {
  const assistant = useAssistant(engine, model);
  const { conversation, turns, restart } = assistant;
  const source = useMemo(
    () => ({ engine, conversation, restart }),
    [engine, conversation, restart],
  );
  const empty = turns.length === 0;
  const questions = suggestionsFor(subjects);
  const closed = blocked || assistant.landing;

  const newConversation = (
    <NewConversation disabled={empty || assistant.landing} onClick={restart} />
  );

  // The composer keeps its place in the tree, so it keeps the focus and what was typed when the
  // first question turns the opening into a conversation.
  const body = (
    <AssistantSource.Provider value={source}>
      <div className={home.chat}>
        {empty ? (
          <Opening name={name} />
        ) : (
          <div className={home.transcript}>
            <AssistantTranscript
              landing={closed}
              onRelease={assistant.release}
              onRetry={assistant.retry}
              turns={turns}
            />
          </div>
        )}
        {notice}
        <div className={cn(home.composer, motion.enter)} data-compact={empty ? undefined : true}>
          <PromptInput
            blocked={closed}
            busy={assistant.busy}
            compact={!empty}
            onAsk={assistant.ask}
            onStop={assistant.stop}
            options={options}
          />
        </div>
        {empty && questions.length > 0 ? (
          <div className={home.emptyBottom}>
            <Examples questions={questions} disabled={closed} onAsk={assistant.ask} />
          </div>
        ) : null}
      </div>
    </AssistantSource.Provider>
  );
  return frame({ newConversation, body });
}
