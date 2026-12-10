"use client";

import type { ReactElement } from "react";
import { Lightbulb } from "lucide-react";
import {
  Button,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui";
import { useGuidance } from "./memory";
import type { HintDefinition } from "./model";
import styles from "./guidance.module.css";

/**
 * A quiet, question-like link next to a buried action. It opens a short explanation and
 * never opens by itself. "Não mostrar mais" hides it for this user until they search for
 * "dicas" in the command palette.
 */
export function Hint({ hint }: { hint: HintDefinition }): ReactElement | null {
  const guidance = useGuidance();
  if (!guidance.loaded || guidance.memory.dismissedHints.includes(hint.id)) return null;
  // The wrapper keeps the link at its own width inside column layouts such as dialog headers.
  return (
    <div className="flex min-w-0">
      <Popover>
        <PopoverTrigger render={<Button variant="text" size="inline" />}>
          <Lightbulb aria-hidden="true" />
          {hint.label}
        </PopoverTrigger>
        <PopoverContent align="start" size="md">
          <div className="grid gap-2">
            <PopoverTitle>{hint.title}</PopoverTitle>
            <PopoverDescription>{hint.body}</PopoverDescription>
            {hint.steps && hint.steps.length > 0 && (
              <ol className={`${styles.steps} text-caption`}>
                {hint.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
            <div className="mt-1 flex items-center justify-between gap-2">
              <PopoverClose
                render={<Button variant="text" size="inline" />}
                onClick={() => guidance.dismissHint(hint.id)}
              >
                Não mostrar mais
              </PopoverClose>
              <PopoverClose render={<Button variant="secondary" size="sm" />}>Entendi</PopoverClose>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
