"use client";

import { Button } from "@lazuli/ui/components/button";
import { MessageFooter } from "@lazuli/ui/components/message";
import { Tooltip, TooltipContent, TooltipTrigger } from "@lazuli/ui/components/tooltip";
import { Check, Copy } from "lucide-react";
import { useEffect, useState, type ReactElement } from "react";

import { elementsCopy } from "./copy";

const COPIED_FEEDBACK_MS = 2000;

/** The row of actions under an assistant answer: for now, copying its text. */
export function AnswerActions({ text }: { text: string }): ReactElement {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    return () => clearTimeout(timeout);
  }, [copied]);

  const label = copied ? elementsCopy.copied : elementsCopy.copyAnswer;
  return (
    <MessageFooter>
      <Tooltip>
        <TooltipTrigger
          aria-label={label}
          render={
            <Button
              onClick={() => {
                void navigator.clipboard.writeText(text).then(() => setCopied(true));
              }}
              size="icon-sm"
              variant="ghost"
            >
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            </Button>
          }
        />
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </MessageFooter>
  );
}
