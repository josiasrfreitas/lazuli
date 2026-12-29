import { useState, type ComponentProps, type FormEvent, type ReactElement } from "react";

import { Check } from "lucide-react";

import { Button, Input, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { signedPlanWords } from "../shared/signed-plan";
import { offerUndo, failureOf, say, useFailure } from "./commands";
import { fullDate, type Person } from "./model";

type Finance = NonNullable<Person["finance"]>;
/** Of one contract, with the version the person is looking at. */
type Signed = {
  contractId: string;
  version: number;
  /** The look of the buttons where it stands; without it, a link in the sentence. */
  button?: string | undefined;
};

function useSignature(contractId: string): {
  save: (version: number, signedOn: string | null) => Promise<Finance["signature"] | null>;
  busy: boolean;
} {
  const utils = trpc.useUtils();
  const failure = useFailure(copyPt.signatureChangedMeanwhile);
  const { mutateAsync } = trpc.finance.setContractSignature.useMutation();
  const [busy, setBusy] = useState(false);
  // The student's page and the class formation tell the same signature, and stay busy until they do.
  const refresh = (): Promise<void[]> =>
    Promise.all([utils.semesterOrganization.invalidate(), utils.finance.invalidate()]);
  return {
    busy,
    save: async (version, signedOn) => {
      setBusy(true);
      try {
        const signature = await mutateAsync({ contractId, version, signedOn });
        await refresh();
        return signature;
      } catch (error) {
        failure(failureOf(error instanceof Error ? error : null));
        void refresh();
        return null;
      } finally {
        setBusy(false);
      }
    },
  };
}

function Trigger({
  button,
  ...props
}: ComponentProps<"button"> & Pick<Signed, "button">): ReactElement {
  if (button) return <button {...props} className={button} type="button" />;
  return <Button {...props} size="inline" type="button" variant="link" />;
}

/** Takes back a signature recorded by mistake. */
export function UndoSignature({ contractId, version, button }: Signed): ReactElement {
  const { save, busy } = useSignature(contractId);
  return (
    <Trigger
      aria-label={copyPt.undoSignature}
      button={button}
      disabled={busy}
      onClick={() =>
        void save(version, null).then((back) => back && say(copyPt.renewalSignatureCleared))
      }
    >
      {copyPt.undo}
    </Trigger>
  );
}

/** Recorded by someone who has seen it signed, with the day it was. */
export function RecordSignature({
  contractId,
  version,
  label = copyPt.renewalRecordSignature,
  button,
}: Signed & { label?: string }): ReactElement {
  const { save, busy } = useSignature(contractId);
  const [open, setOpen] = useState(false);
  const today = toDateOnlySaoPaulo(new Date());
  const [typed, setTyped] = useState(fullDate(today));
  const iso = parseDateBR(typed);
  const ahead = Boolean(iso && iso > today);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!iso || ahead || busy) return;
    void save(version, iso).then((saved) => {
      if (!saved) return;
      setOpen(false);
      offerUndo(copyPt.renewalSignatureRecorded, () => void save(saved.version, null));
    });
  };
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={<Trigger aria-label={copyPt.renewalRecordSignature} button={button} />}
      >
        {label}
      </PopoverTrigger>
      <PopoverContent align="start" size="sm">
        <form className="grid gap-3" noValidate onSubmit={submit}>
          <PopoverTitle>{copyPt.renewalSignedOn}</PopoverTitle>
          <Input
            aria-invalid={!iso || ahead}
            aria-label={copyPt.renewalSignedOn}
            autoComplete="off"
            inputMode="numeric"
            name="signedOn"
            onChange={(event) => setTyped(maskDateBR(event.currentTarget.value))}
            placeholder={copyPt.ddMmYyyyLabel}
            size="sm"
            value={typed}
          />
          {ahead ? (
            <p className="text-caption text-destructive" role="alert">
              {copyPt.theDateCannotBeFuture}
            </p>
          ) : null}
          <Button disabled={busy || !iso || ahead} size="sm" type="submit">
            {copyPt.record2}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** The contract's signature, recorded by someone who has seen it signed, and undone the same way. */
export function SignatureValue({ finance }: { finance: Finance }): ReactElement {
  const { signature, contractId } = finance;
  const { version } = signature;
  if (signature.state === "signed" && signature.date)
    return (
      <span className="flex min-h-8 flex-wrap items-center gap-x-3">
        <span
          className="lz-arrive flex h-8 items-center gap-2 font-display text-h3 font-medium tabular-nums"
          title={signature.recordedBy?.name}
        >
          <Check aria-hidden="true" className="size-4 text-success" />
          {formatMessage(copyPt.renewalSignedAt, fullDate(signature.date))}
        </span>
        {contractId ? <UndoSignature contractId={contractId} version={version} /> : null}
        {signature.signedPlan ? (
          <span className="basis-full text-caption text-muted-foreground">
            {signature.signedPlan === "unknown" ? null : `${copyPt.ledgerPlanChangedSince} `}
            {signedPlanWords(signature.signedPlan)}
          </span>
        ) : null}
      </span>
    );
  return (
    <span className="flex min-h-8 flex-wrap items-center gap-x-3">
      <span className="lz-arrive text-control text-muted-foreground">
        {copyPt.renewalNoInformation}
      </span>
      {contractId ? <RecordSignature contractId={contractId} version={version} /> : null}
    </span>
  );
}
