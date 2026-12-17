"use client";

import type { ChatViewAsProfile } from "@lazuli/api";
import type { StaffRole } from "@lazuli/auth/roles";
import { cn } from "@lazuli/ui/lib/utils";
import { ArrowUpRight, Eye, EyeOff } from "lucide-react";
import type { ReactElement } from "react";

import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";
import opening from "./chat-opening.module.css";
import styles from "./inicio.module.css";
import { moduleLabel, shownRole, suggestionsFor } from "./profile";

/*
 * The empty conversation: greeting, composer and suggestions in their final place from the first
 * paint. Only what the server decides waits, as bars in the exact shape of what replaces them.
 */

function SuggestionCard({
  module,
  question,
  onAsk,
  disabled,
  waiting,
  editing,
}: {
  module: string;
  question: string;
  onAsk: (question: string) => void;
  /** While the chat cannot take a question (not configured, a limit reached). */
  disabled: boolean;
  waiting: boolean;
  /** Personalizing: the card shows and toggles whether it is kept. */
  editing?: { kept: boolean; onToggle: () => void } | undefined;
}): ReactElement {
  if (editing)
    return (
      <button
        aria-pressed={editing.kept}
        className={styles.suggestion}
        data-kept={editing.kept}
        onClick={editing.onToggle}
        type="button"
      >
        <span className={styles.suggestionModule}>{module}</span>
        <span className={styles.suggestionQuestion}>{question}</span>
        {editing.kept ? (
          <Eye aria-hidden="true" className={cn(styles.suggestionIcon, motion.swap)} key="on" />
        ) : (
          <EyeOff aria-hidden="true" className={cn(styles.suggestionIcon, motion.swap)} key="off" />
        )}
      </button>
    );
  return (
    <button
      className={cn(styles.suggestion, opening.card, waiting && motion.shimmer)}
      data-waiting={waiting || undefined}
      disabled={disabled}
      onClick={() => onAsk(question)}
      type="button"
    >
      <span className={styles.suggestionModule}>
        <span className={opening.words}>{module}</span>
      </span>
      <span className={styles.suggestionQuestion}>
        <span className={opening.words}>{question}</span>
      </span>
      <ArrowUpRight aria-hidden="true" className={styles.suggestionIcon} />
    </button>
  );
}

export function Greeting({ name }: { name: string }): ReactElement {
  const first = name.trim().split(/\s+/u)[0];
  if (!first) return <h2 className={cn(styles.greeting, motion.enter)}>{copyPt.hello2}</h2>;
  const [before, after] = copyPt.inicioGreetingName.split("{0}");
  return (
    <h2 className={cn(styles.greeting, motion.enter)}>
      {before}
      <em>{first}</em>
      {after}
    </h2>
  );
}

export function SuggestionList({
  role,
  viewAs,
  disabled,
  waiting = false,
  onAsk,
  hidden,
  onToggle,
}: {
  role: StaffRole;
  viewAs: ChatViewAsProfile;
  disabled: boolean;
  /** Drawn in their final shape, the words still as bars, until the chat can take a question. */
  waiting?: boolean;
  onAsk: (question: string) => void;
  /** Suggestions the person dismissed (personalization). */
  hidden: readonly string[];
  /** Personalizing: every suggestion shows, each toggles whether it is kept. */
  onToggle?: ((item: string) => void) | undefined;
}): ReactElement | null {
  const suggestions = suggestionsFor(shownRole(role, viewAs)).filter(
    (suggestion) => onToggle !== undefined || !hidden.includes(suggestion.item),
  );
  if (suggestions.length === 0) return null;
  return (
    <ul
      aria-busy={waiting}
      aria-label={copyPt.inicioSuggestionsLabel}
      className={cn(styles.suggestions, motion.stagger)}
      key={viewAs}
    >
      {suggestions.map((suggestion) => (
        <li key={suggestion.question}>
          <SuggestionCard
            disabled={disabled}
            waiting={waiting}
            editing={
              onToggle
                ? {
                    kept: !hidden.includes(suggestion.item),
                    onToggle: () => onToggle(suggestion.item),
                  }
                : undefined
            }
            module={moduleLabel(suggestion.module)}
            onAsk={onAsk}
            question={suggestion.question}
          />
        </li>
      ))}
    </ul>
  );
}

/** The usage button, in its place. */
export function UsageLoading(): ReactElement {
  return (
    <span
      aria-hidden="true"
      className={cn("size-control-sm shrink-0 rounded-sm", opening.option, motion.shimmer)}
    />
  );
}

/** The usage button and the model's name, in their place. */
export function ModelOptionsLoading({ compact }: { compact: boolean }): ReactElement {
  return (
    <div aria-hidden="true" className="flex items-center gap-2" data-model-loading>
      <UsageLoading />
      <span
        className={cn(
          "h-control-sm shrink-0 rounded-sm",
          opening.option,
          compact ? "w-8 sm:w-28" : "w-44",
          motion.shimmer,
        )}
      />
    </div>
  );
}
