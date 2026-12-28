import { useState, type FormEvent, type ReactElement } from "react";

import { Check } from "lucide-react";

import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  toastManager,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { signedPlanWords } from "../shared/signed-plan";
import { offerUndo, failureOf, useFailure } from "./commands";
import { fullDate, type Person } from "./model";

type Finance = NonNullable<Person["finance"]>;

function useSignature(contractId: string | null): {
  save: (version: number, signedOn: string | null) => Promise<Finance["signature"] | null>;
  busy: boolean;
} {
  const utils = trpc.useUtils();
  const failure = useFailure();
  const mutation = trpc.finance.setContractSignature.useMutation();
  return {
    busy: mutation.isPending,
    save: async (version, signedOn) => {
      if (!contractId) return null;
      try {
        const signature = await mutation.mutateAsync({ contractId, version, signedOn });
        await utils.semesterOrganization.invalidate();
        return signature;
      } catch (error) {
        failure(failureOf(error instanceof Error ? error : null));
        return null;
      }
    },
  };
}

/** The contract's signature, recorded by someone who has seen it signed, and undone the same way. */
export function SignatureValue({ finance }: { finance: Finance }): ReactElement {
  const { signature, contractId } = finance;
  const { save, busy } = useSignature(contractId);
  const [open, setOpen] = useState(false);
  const today = fullDate(toDateOnlySaoPaulo(new Date()));
  const [typed, setTyped] = useState(today);
  const iso = parseDateBR(typed);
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
        <Button
          disabled={busy}
          onClick={() =>
            void save(signature.version, null).then(
              (back) =>
                back &&
                toastManager.add({ title: copyPt.renewalSignatureCleared, type: "job-success" }),
            )
          }
          size="inline"
          variant="link"
        >
          {copyPt.undo}
        </Button>
        {signature.signedPlan ? (
          <span className="basis-full text-caption text-muted-foreground">
            {signature.signedPlan === "unknown" ? null : `${copyPt.ledgerPlanChangedSince} `}
            {signedPlanWords(signature.signedPlan)}
          </span>
        ) : null}
      </span>
    );
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!iso) return;
    void save(signature.version, iso).then((saved) => {
      if (!saved) return;
      setOpen(false);
      offerUndo(copyPt.renewalSignatureRecorded, () => void save(saved.version, null));
    });
  };
  return (
    <span className="flex min-h-8 flex-wrap items-center gap-x-3">
      <span className="lz-arrive text-control text-muted-foreground">
        {copyPt.renewalNoInformation}
      </span>
      {contractId && (
        <Popover onOpenChange={setOpen} open={open}>
          <PopoverTrigger render={<Button size="inline" variant="link" />}>
            {copyPt.renewalRecordSignature}
          </PopoverTrigger>
          <PopoverContent align="start" size="sm">
            <form className="grid gap-3" noValidate onSubmit={submit}>
              <PopoverTitle>{copyPt.renewalSignedOn}</PopoverTitle>
              <Input
                aria-invalid={!iso}
                aria-label={copyPt.renewalSignedOn}
                autoComplete="off"
                inputMode="numeric"
                name="signedOn"
                onChange={(event) => setTyped(maskDateBR(event.currentTarget.value))}
                placeholder={copyPt.ddMmYyyyLabel}
                size="sm"
                value={typed}
              />
              <Button disabled={busy || !iso} size="sm" type="submit">
                {copyPt.record2}
              </Button>
            </form>
          </PopoverContent>
        </Popover>
      )}
    </span>
  );
}
