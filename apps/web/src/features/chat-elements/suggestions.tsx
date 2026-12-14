"use client";

import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { elementsCopy } from "./copy";
import motion from "./motion.module.css";

/** Starting questions under the composer while the conversation is empty; one click asks it. */
export function Suggestions({ onAsk }: { onAsk: (question: string) => void }): ReactElement {
  return (
    <ul
      aria-label={elementsCopy.suggestionsLabel}
      className={cn("flex flex-wrap gap-2", motion.stagger)}
    >
      {elementsCopy.suggestions.map((question) => (
        <li key={question}>
          <Button
            className="h-auto min-h-8 max-w-full whitespace-normal"
            onClick={() => onAsk(question)}
            size="sm"
            variant="secondary"
          >
            {question}
          </Button>
        </li>
      ))}
    </ul>
  );
}
