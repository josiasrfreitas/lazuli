import { useState, type FormEvent, type ReactElement } from "react";

import { Button, Input, PopoverContent, PopoverTitle } from "@lazuli/ui";
import { exitRiskReasonLabels } from "@lazuli/validators";

import copyPt from "../../i18n/pt";

export type ReasonCode = keyof typeof exitRiskReasonLabels;
type Pick = (reason: ReasonCode, narrative: string) => void;
const LISTED = (Object.entries(exitRiskReasonLabels) as [ReasonCode, string][]).filter(
  ([code]) => code !== "OTHER",
);
const MIN_LETTERS = 3;

function OtherReason({ busy, pick }: { busy: boolean; pick: Pick }): ReactElement {
  const [other, setOther] = useState("");
  const text = other.trim();
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // The popover may be inside another form, which has nothing to send.
    event.stopPropagation();
    if (!busy && text.length >= MIN_LETTERS) pick("OTHER", text);
  };
  return (
    <form className="mt-1 flex gap-1" noValidate onSubmit={submit}>
      <Input
        aria-label={copyPt.otherReason}
        autoComplete="off"
        name="otherReason"
        onChange={(event) => setOther(event.currentTarget.value)}
        placeholder={copyPt.otherReason}
        size="sm"
        value={other}
      />
      <Button
        disabled={busy || text.length < MIN_LETTERS}
        size="sm"
        type="submit"
        variant="secondary"
      >
        {copyPt.record2}
      </Button>
    </form>
  );
}

/** Why someone may leave: one click on a listed reason, or a few words. */
export function RiskReasons({
  busy,
  pick,
  close,
}: {
  busy: boolean;
  pick: Pick;
  close: () => void;
}): ReactElement {
  return (
    <PopoverContent
      align="end"
      className="grid grid-cols-[minmax(0,1fr)] justify-items-stretch gap-1"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Only the reasons close, not the panel they were opened from.
        event.stopPropagation();
        close();
      }}
      size="md"
    >
      <PopoverTitle className="pb-1">{copyPt.reason}</PopoverTitle>
      {LISTED.map(([code, label]) => (
        <Button
          key={code}
          className="justify-start"
          disabled={busy}
          onClick={() => pick(code, label)}
          size="sm"
          type="button"
          variant="secondary"
        >
          <span className="truncate">{label}</span>
        </Button>
      ))}
      <OtherReason busy={busy} pick={pick} />
    </PopoverContent>
  );
}
