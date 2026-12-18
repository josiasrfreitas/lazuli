import type { ReactElement } from "react";

import copyPt from "../../i18n/pt.json";
import { Badge } from "../badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select";
import { Tooltip, TooltipContent, TooltipTrigger } from "../tooltip";
import type { NoteSubject } from "./model";

const audience = (subject: NoteSubject | undefined): string => (subject?.audience ?? []).join(", ");

/** Who sees the note comes with the pointer or the focus; it is never fixed text. */
export function SubjectBadge({ subject }: { subject: NoteSubject }): ReactElement {
  const who = audience(subject);
  if (!who) return <Badge>{subject.label}</Badge>;
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={`${subject.label}, ${copyPt.noteAudience} ${who}`}
        className="inline-flex rounded-sm outline-none focus-visible:shadow-focus"
        type="button"
      >
        <Badge>{subject.label}</Badge>
      </TooltipTrigger>
      <TooltipContent>
        {copyPt.noteAudience} {who}
      </TooltipContent>
    </Tooltip>
  );
}

export function SubjectSelect({
  subjects,
  value,
  onChange,
}: {
  subjects: readonly NoteSubject[];
  value: string;
  onChange: (subject: string) => void;
}): ReactElement {
  const items = subjects.map(({ id, label }) => ({ value: id, label }));
  const who = audience(subjects.find((subject) => subject.id === value));
  const select = (
    <Select
      items={items}
      onValueChange={(next: string | null) => {
        if (next) onChange(next);
      }}
      value={value}
    >
      <SelectTrigger
        aria-label={who ? `${copyPt.subject}, ${copyPt.noteAudience} ${who}` : copyPt.subject}
        className="w-36"
        size="sm"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  if (!who) return select;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{select}</TooltipTrigger>
      <TooltipContent side="bottom">
        {copyPt.noteAudience} {who}
      </TooltipContent>
    </Tooltip>
  );
}
