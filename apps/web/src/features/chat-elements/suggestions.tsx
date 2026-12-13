"use client";

import { Button } from "@lazuli/ui/components/button";
import type { ReactElement } from "react";

import { elementsCopy } from "./copy";

/** Starting questions under the composer while the conversation is empty; one click asks it. */
export function Suggestions({ onAsk }: { onAsk: (question: string) => void }): ReactElement {
  return (
    <ul aria-label={elementsCopy.suggestionsLabel} className="flex flex-wrap gap-2">
      {elementsCopy.suggestions.map((question) => (
        <li key={question}>
          <Button onClick={() => onAsk(question)} size="sm" variant="secondary">
            {question}
          </Button>
        </li>
      ))}
    </ul>
  );
}
