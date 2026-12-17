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
import { offerUndo, failureOf, useFailure } from "./commands";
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

type Risk = {
  busy: boolean;
  flag: (riskReason: ReasonCode, narrative: string) => Promise<boolean>;
  retire: (version: number) => Promise<void>;
};

/** Signalling and retiring, each with one id for its retries and the page read again after. */
function useRisk(person: Person, semesterId: string): Risk {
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
  const undo = (): void => {
    // Signalling gives no version back: the way back reads the one now on record.
    utils.semesterOrganization.central.person
      .fetch({ semesterId, id: person.id }, { staleTime: 0 })
      .then(({ person: now }) => retire(now.version))
      .then(() => toastManager.add({ title: copyPt.renewalUndone, type: "job-success" }))
      .catch((error: Error) => failure(error));
  };
  const flag = async (riskReason: ReasonCode, narrative: string): Promise<boolean> => {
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
      await refresh();
      offerUndo(copyPt.atRisk, undo);
      return true;
    } catch (error) {
      failure(failureOf(error instanceof Error ? error : null));
      return false;
    }
  };
  return { busy: record.isPending, flag, retire };
}

function OtherReason({ risk, done }: { risk: Risk; done: () => void }): ReactElement {
  const [other, setOther] = useState("");
  const text = other.trim();
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (text.length >= MIN_LETTERS) void risk.flag("OTHER", text).then((saved) => saved && done());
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
        disabled={risk.busy || text.length < MIN_LETTERS}
        size="sm"
        type="submit"
        variant="secondary"
      >
        {copyPt.record2}
      </Button>
    </form>
  );
}

/** The team's own signal: put with a short reason, taken off with one click. */
export function RiskFlag({
  person,
  semesterId,
}: {
  person: Person;
  semesterId: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const failure = useFailure();
  const risk = useRisk(person, semesterId);
  if (person.riskActive)
    return (
      <Button
        disabled={risk.busy}
        onClick={() =>
          void risk
            .retire(person.version)
            .then(() =>
              toastManager.add({ title: copyPt.renewalSignalRemoved, type: "job-success" }),
            )
            .catch((error: Error) => failure(error))
        }
        size="sm"
        variant="ghost"
      >
        {copyPt.renewalRemoveSignal}
      </Button>
    );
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
            disabled={risk.busy}
            onClick={() => void risk.flag(code, label).then((saved) => saved && setOpen(false))}
            size="sm"
            variant="secondary"
          >
            <span className="truncate">{label}</span>
          </Button>
        ))}
        <OtherReason done={() => setOpen(false)} risk={risk} />
      </PopoverContent>
    </Popover>
  );
}
