"use client";

import { chatQuestionSchema, MAX_QUESTION_LENGTH } from "@lazuli/validators";
import { useId, useState, type KeyboardEvent, type ReactElement } from "react";
import { formatMessage } from "../../i18n/format-message";
import { useLocale } from "../../i18n/locale";
import { elementsCopy } from "./copy";
import motion from "./motion.module.css";

// Bound synchronous normalization work without truncating a paste or changing the API byte cap.
const MAX_RAW_QUESTION_LENGTH = 8192;

export function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

export function useQuestionField(): {
  question: string;
  setQuestion: (value: string) => void;
  text: string | undefined;
  overLimit: boolean;
  limitId: string;
} {
  const [question, setQuestion] = useState("");
  const limitId = useId();
  if (question.length > MAX_RAW_QUESTION_LENGTH)
    return { question, setQuestion, text: undefined, overLimit: true, limitId };
  const parsed = chatQuestionSchema.safeParse(question);
  const overLimit = parsed.error?.issues.some((issue) => issue.code === "too_big") ?? false;
  return { question, setQuestion, text: parsed.data, overLimit, limitId };
}

export function QuestionLimit({ id, active }: { id: string; active: boolean }): ReactElement {
  const { translate, locale } = useLocale();
  const message = formatMessage(
    translate(elementsCopy.questionTooLong),
    MAX_QUESTION_LENGTH.toLocaleString(locale),
  );
  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      role="status"
      id={id}
      className={`text-caption text-destructive ${motion.status} ${active ? "opacity-100" : "opacity-0"}`}
    >
      {active ? (
        message
      ) : (
        <span aria-hidden="true" className={motion.limitPlaceholder} data-message={message} />
      )}
    </div>
  );
}
