import { useRef, useState, type FormEvent, type ReactElement } from "react";

import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  toastManager,
} from "@lazuli/ui";
import { exitRiskReasonLabels } from "@lazuli/validators";

import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import { offerUndo, useFailure } from "./commands";
import type { Person } from "./model";

type ReasonCode = keyof typeof exitRiskReasonLabels;
const LISTED = (Object.entries(exitRiskReasonLabels) as [ReasonCode, string][]).filter(
  ([code]) => code !== "OTHER",
);
const MIN_LETTERS = 3;

/** One id for each act, kept while it is retried, so a repeated click records it once. */
function useActId(): { current: () => string; spent: () => void } {
  const id = useRef<string | null>(null);
  return {
    current: () => (id.current ??= crypto.randomUUID()),
    spent: () => {
      id.current = null;
    },
  };
}

export const mayFlag = (person: Person): boolean =>
  !person.entry && !person.exit && person.finishing !== "done";

/** The team's own signal: put with a short reason, taken off with one click. */
export function RiskFlag({
  person,
  semesterId,
}: {
  person: Person;
  semesterId: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState("");
  const act = useActId();
  const utils = trpc.useUtils();
  const failure = useFailure();
  const record = trpc.semesterOrganization.recordCase.useMutation();
  const refresh = (): Promise<void> => utils.semesterOrganization.central.invalidate();
  const retire = async (version: number): Promise<void> => {
    await record.mutateAsync({
      semesterId,
      id: person.id,
      eventId: act.current(),
      kind: "REVIEW",
      reassessment: "RESOLVED",
      version,
    });
    act.spent();
    await refresh();
  };
  const flag = async (riskReason: ReasonCode, narrative: string): Promise<void> => {
    try {
      await record.mutateAsync({
        semesterId,
        id: person.id,
        eventId: act.current(),
        kind: "RISK",
        riskReason,
        narrative,
      });
      act.spent();
      setOpen(false);
      setOther("");
      await refresh();
      offerUndo(copyPt.atRisk, () => {
        // Signalling gives no version back: the way back reads the one now on record.
        utils.semesterOrganization.central.person
          .fetch({ semesterId, id: person.id }, { staleTime: 0 })
          .then(({ person: now }) => retire(now.version))
          .then(() => toastManager.add({ title: copyPt.renewalUndone, type: "job-success" }))
          .catch(failure);
      });
    } catch (error) {
      failure(error);
    }
  };
  if (person.riskActive)
    return (
      <Button
        disabled={record.isPending}
        onClick={() =>
          void retire(person.version)
            .then(() =>
              toastManager.add({ title: copyPt.renewalSignalRemoved, type: "job-success" }),
            )
            .catch(failure)
        }
        size="sm"
        variant="ghost"
      >
        {copyPt.renewalRemoveSignal}
      </Button>
    );
  const submitOther = (event: FormEvent): void => {
    event.preventDefault();
    if (other.trim().length >= MIN_LETTERS) void flag("OTHER", other.trim());
  };
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger render={<Button size="sm" variant="ghost" />}>
        {copyPt.signalRisk}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="grid grid-cols-[minmax(0,1fr)] justify-items-stretch gap-1"
        size="md"
      >
        <PopoverTitle className="pb-1">{copyPt.reason}</PopoverTitle>
        {LISTED.map(([code, label]) => (
          <Button
            key={code}
            className="justify-start"
            disabled={record.isPending}
            onClick={() => void flag(code, label)}
            size="sm"
            variant="secondary"
          >
            <span className="truncate">{label}</span>
          </Button>
        ))}
        <form className="mt-1 flex gap-1" noValidate onSubmit={submitOther}>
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
            disabled={record.isPending || other.trim().length < MIN_LETTERS}
            size="sm"
            type="submit"
            variant="secondary"
          >
            {copyPt.record2}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
