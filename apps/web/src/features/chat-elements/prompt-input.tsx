"use client";

import { Button } from "@lazuli/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@lazuli/ui/components/input-group";
import { chatQuestionSchema } from "@lazuli/validators";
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

import { useLocale } from "../../i18n/locale";
import { elementsCopy } from "./copy";
import motion from "./motion.module.css";

/**
 * The composer: one card with the question on top and a toolbar below it, options on the left and
 * the single action on the right (Send, or Stop while an answer is being produced). Enter sends,
 * Shift+Enter breaks the line, and the field keeps the focus after sending.
 */
export function PromptInput({
  blocked = false,
  busy,
  onAsk,
  onStop,
  options,
}: {
  /** True while a limit refuses new questions: the field stays editable, Send does not. */
  blocked?: boolean;
  busy: boolean;
  onAsk: (text: string) => void;
  onStop: () => void;
  options?: ReactNode;
}): ReactElement {
  const { translate } = useLocale();
  const hintId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [question, setQuestion] = useState("");
  const parsed = chatQuestionSchema.safeParse(question);
  const canSend = parsed.success && !busy && !blocked;

  function ask(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!canSend) return;
    onAsk(parsed.data);
    setQuestion("");
    // Sending with the button would leave the focus on a control that turns into Stop.
    fieldRef.current?.focus();
  }

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    formRef.current?.requestSubmit();
  }

  return (
    <form className="shrink-0" onSubmit={ask} ref={formRef}>
      <InputGroup>
        <InputGroupTextarea
          aria-describedby={hintId}
          aria-label={translate(elementsCopy.promptLabel)}
          autoComplete="off"
          autoFocus
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={submitOnEnter}
          placeholder={translate(elementsCopy.promptPlaceholder)}
          ref={fieldRef}
          value={question}
        />
        <InputGroupAddon>
          {options}
          <span className="sr-only" id={hintId}>
            {elementsCopy.promptHint}
          </span>
          <SendOrStop
            busy={busy}
            canSend={canSend}
            onStop={() => {
              onStop();
              fieldRef.current?.focus();
            }}
          />
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}

/** The composer's single action: Send, or Stop while an answer is being produced. */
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
        aria-label={elementsCopy.stop}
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
      aria-label={elementsCopy.send}
      className="ml-auto"
      disabled={!canSend}
      size="icon-sm"
      type="submit"
    >
      <ArrowUp aria-hidden="true" className={motion.swap} />
    </Button>
  );
}
