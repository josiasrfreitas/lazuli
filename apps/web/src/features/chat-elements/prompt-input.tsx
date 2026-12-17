"use client";

import { Button } from "@lazuli/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@lazuli/ui/components/input-group";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowUp, Square } from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  type FormEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";

import { useLocale } from "../../i18n/locale";
import blocks from "../catalog-blocks/motion.module.css";
import { elementsCopy } from "./copy";
import { QuestionLimit, submitOnEnter, useQuestionField } from "./question-limit";
import motion from "./motion.module.css";

/** Keeps what was typed on the server's drawing, before the page came alive. */
function useTypedEarly(
  field: RefObject<HTMLTextAreaElement | null>,
  keep: (typed: string) => void,
): void {
  useLayoutEffect(() => {
    if (field.current?.value) keep(field.current.value);
  }, [field, keep]);
}

/**
 * The composer: one card with the question on top and a toolbar below it, options on the left and
 * the single action on the right (Send, or Stop while an answer is being produced). Enter sends,
 * Shift+Enter breaks the line, and the field keeps the focus after sending. `compact` rests as a
 * single thin line with the options and the action beside the question; it is the same field, so
 * changing it keeps the focus and what was typed.
 */
export function PromptInput({
  blocked = false,
  busy,
  compact = false,
  onAsk,
  onStop,
  options,
}: {
  /** True while new questions are refused: the field stays editable, Send does not. */
  blocked?: boolean;
  busy: boolean;
  compact?: boolean;
  /** Sends the question. Only an explicit false says it was not taken, and keeps what was typed. */
  onAsk: ((text: string) => void) | ((text: string) => boolean);
  onStop: () => void;
  options?: ReactNode;
}): ReactElement {
  const { translate } = useLocale();
  const hintId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const { question, setQuestion, text, overLimit, limitId } = useQuestionField();
  useTypedEarly(fieldRef, setQuestion);
  const canSend = Boolean(text) && !busy && !blocked;

  function ask(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!canSend || !text) return;
    if (onAsk(text) === false) return;
    setQuestion("");
    // Sending with the button would leave the focus on a control that turns into Stop.
    fieldRef.current?.focus();
  }

  return (
    <form className="shrink-0" onSubmit={ask}>
      <InputGroup inline={compact}>
        <InputGroupTextarea
          aria-describedby={overLimit ? `${hintId} ${limitId}` : hintId}
          aria-invalid={overLimit}
          aria-label={translate(elementsCopy.promptLabel)}
          autoComplete="off"
          autoFocus
          className="max-h-58"
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={submitOnEnter}
          placeholder={translate(elementsCopy.promptPlaceholder)}
          ref={fieldRef}
          rows={compact ? 1 : undefined}
          value={question}
        />
        {/* Compact, the message takes a row of its own below the line, only while it applies. */}
        <div
          className={compact ? cn("order-last basis-full", blocks.expand) : undefined}
          data-open={!compact || overLimit}
        >
          <div>
            <div className={compact ? "px-4 pt-1 pb-2" : "px-4 pt-2 pb-1"}>
              <QuestionLimit id={limitId} active={overLimit} />
            </div>
          </div>
        </div>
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
