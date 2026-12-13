"use client";

import { Button } from "@lazuli/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@lazuli/ui/components/input-group";
import { ArrowUp, Square } from "lucide-react";
import {
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import { labCopy } from "~/features/chat-lab/copy";

import { elementsCopy } from "./copy";

const MAX_QUESTION_LENGTH = 1000;

/**
 * The question field: Enter sends, Shift+Enter breaks the line, and the single action is Send, or
 * Stop while an answer is being produced. `options` sits beside it, as the model choice does.
 */
export function PromptInput({
  busy,
  onAsk,
  onStop,
  options,
}: {
  busy: boolean;
  onAsk: (text: string) => void;
  onStop: () => void;
  options?: ReactNode;
}): ReactElement {
  const hintId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [question, setQuestion] = useState("");
  const canSend = question.trim().length > 0 && !busy;

  function ask(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!canSend) return;
    onAsk(question.trim());
    setQuestion("");
  }

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    formRef.current?.requestSubmit();
  }

  return (
    <form onSubmit={ask} ref={formRef}>
      <InputGroup>
        <InputGroupTextarea
          aria-describedby={hintId}
          aria-label={elementsCopy.promptLabel}
          autoComplete="off"
          autoFocus
          maxLength={MAX_QUESTION_LENGTH}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={submitOnEnter}
          placeholder={labCopy.questionPlaceholder}
          rows={2}
          value={question}
        />
        <InputGroupAddon>
          {options}
          <span className="sr-only" id={hintId}>
            {elementsCopy.promptHint}
          </span>
          {busy ? (
            <Button
              aria-label={elementsCopy.stop}
              className="ml-auto"
              onClick={onStop}
              size="icon-sm"
              variant="secondary"
            >
              <Square aria-hidden="true" />
            </Button>
          ) : (
            <Button
              aria-label={elementsCopy.send}
              className="ml-auto"
              disabled={!canSend}
              size="icon-sm"
              type="submit"
            >
              <ArrowUp aria-hidden="true" />
            </Button>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}
