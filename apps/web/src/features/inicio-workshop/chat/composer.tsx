"use client";

import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowUp, Square } from "lucide-react";
import {
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import motion from "../motion.module.css";
import { ModelSelect, type ModelId } from "./model-select";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "./primitives";
import { UsageRing } from "./usage-ring";

/*
 * The composer (spike: `chat-elements/prompt-input.tsx`): the question on top, a toolbar below with
 * the usage ring and the model on the left and the single action on the right (Send, or Stop while
 * an answer arrives). Enter sends, Shift+Enter breaks the line, the field keeps the focus.
 */

const MAX_QUESTION_LENGTH = 1000;

export type ComposerProps = {
  busy: boolean;
  /** The weekly limit refuses new questions: the field stays editable, Send does not. */
  blocked: boolean;
  usage: number;
  /** Money and tokens of the week, for Dev only; `null` hides them. */
  cost: string | null;
  onAsk: (question: string) => void;
  onStop: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
};

function SendOrStop({
  busy,
  canSend,
  onStop,
}: {
  busy: boolean;
  canSend: boolean;
  onStop: () => void;
}): ReactElement {
  if (busy)
    return (
      <Button
        aria-label="Parar resposta"
        className="ml-auto"
        onClick={onStop}
        size="icon-sm"
        variant="secondary"
      >
        <Square aria-hidden="true" className={motion.swap} />
      </Button>
    );
  return (
    <Button
      aria-label="Enviar pergunta"
      className="ml-auto"
      disabled={!canSend}
      size="icon-sm"
      type="submit"
    >
      <ArrowUp aria-hidden="true" className={motion.swap} />
    </Button>
  );
}

export function Composer(props: ComposerProps): ReactElement {
  const hintId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [question, setQuestion] = useState("");
  const [model, setModel] = useState<ModelId>("gpt-6-luna");
  const canSend = question.trim().length > 0 && !props.busy && !props.blocked;

  function ask(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!canSend) return;
    props.onAsk(question.trim());
    setQuestion("");
    fieldRef.current?.focus();
  }

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    formRef.current?.requestSubmit();
  }

  return (
    <form className={cn("shrink-0", props.className)} onSubmit={ask} ref={formRef}>
      <InputGroup>
        <InputGroupTextarea
          aria-describedby={hintId}
          aria-label="Pergunta sobre a escola"
          autoComplete="off"
          autoFocus={props.autoFocus}
          maxLength={MAX_QUESTION_LENGTH}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={submitOnEnter}
          placeholder={props.placeholder ?? "Pergunte sobre alunos, turmas, matrículas…"}
          ref={fieldRef}
          value={question}
        />
        <InputGroupAddon>
          <UsageRing cost={props.cost} fraction={props.usage} />
          <ModelSelect onChange={setModel} showPrice={props.cost !== null} value={model} />
          <span className="sr-only" id={hintId}>
            Enter envia · Shift+Enter quebra a linha
          </span>
          <SendOrStop
            busy={props.busy}
            canSend={canSend}
            onStop={() => {
              props.onStop();
              fieldRef.current?.focus();
            }}
          />
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}
