"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import type { ChatUIMessage } from "@lazuli/api";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui/components/popover";

type Sources = Extract<ChatUIMessage["parts"][number], { type: "data-sources" }>["data"];
function Figure({ value, detail }: Sources["sources"][number]): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        className="cursor-help font-medium tabular-nums underline decoration-dotted underline-offset-4"
        openOnHover
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        aria-label={"Fonte de " + value}
      >
        {value}
      </PopoverTrigger>
      <PopoverContent finalFocus={false} initialFocus={false} side="top" size="md">
        <PopoverTitle>Origem do valor</PopoverTitle>
        <p className="max-h-48 overflow-y-auto wrap-anywhere">{detail}</p>
      </PopoverContent>
    </Popover>
  );
}
export function SourcedText({ text, sources }: Sources): ReactElement {
  let position = 0;
  const parts: ReactNode[] = [];
  for (const source of sources) {
    parts.push(text.slice(position, source.start), <Figure key={source.start} {...source} />);
    position = source.start + source.value.length;
  }
  return (
    <p className="whitespace-pre-wrap text-body text-foreground">
      {parts}
      {text.slice(position)}
    </p>
  );
}

export function sourcedText(message: ChatUIMessage, text: string): ReactElement | null {
  const source = message.parts.find(
    (entry) => entry.type === "data-sources" && text.startsWith(entry.data.text),
  );
  return source?.type === "data-sources" ? <SourcedText {...source.data} text={text} /> : null;
}
