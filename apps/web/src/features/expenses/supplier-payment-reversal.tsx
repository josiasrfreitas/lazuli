"use client";
import copyPt from "../../i18n/pt";
import { useRef, useState, type ReactElement, type RefObject } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { supplierPaymentReversalSchema } from "@lazuli/validators";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  Field,
  FieldError,
  FormSection,
  Input,
  Label,
  toastManager,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";

export type HistoricalPayment = RouterOutputs["finance"]["supplierPaymentHistory"][number];

export function AllocationList({
  allocations,
  installmentId,
}: {
  allocations: HistoricalPayment["allocations"];
  installmentId: string;
}): ReactElement {
  return (
    <ul className="my-2 grid gap-1">
      {allocations.map((allocation) => (
        <li key={allocation.installmentId} className="flex justify-between gap-2">
          <span className="min-w-0 break-words">
            {allocation.reason} · {formatDateOnlyBR(allocation.dueDate)}
            {allocation.installmentId === installmentId && " (esta parcela)"}
          </span>
          <span className="shrink-0 font-numeric">{money(allocation.amountCents)}</span>
        </li>
      ))}
    </ul>
  );
}

type ReversalProps = { payment: HistoricalPayment; installmentId: string; close: () => void };

export function SupplierPaymentReversalDialog(props: ReversalProps): ReactElement {
  const first = useRef<HTMLInputElement>(null);
  const utils = trpc.useUtils();
  const mutation = trpc.finance.reverseSupplierPayment.useMutation({
    onSuccess: () => {
      toastManager.add({ title: copyPt.paymentsOff, type: "success" });
      props.close();
      void utils.finance.supplierPaymentHistory.invalidate();
      void utils.finance.payables.invalidate();
    },
    onError: (error) => {
      if (error.data?.code === "CONFLICT") {
        void utils.finance.supplierPaymentHistory.invalidate();
        void utils.finance.payables.invalidate();
      }
    },
  });
  let failure = "";
  if (mutation.error) {
    failure =
      mutation.error.data?.code === "CONFLICT"
        ? mutation.error.message
        : copyPt.unableToConfirmReversalTryAgain;
  }
  return (
    <Dialog
      open
      onOpenChange={(open, event) => {
        if (mutation.isPending) event.cancel();
        else if (!open) props.close();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent initialFocus={first} showCloseButton={!mutation.isPending}>
          <DialogHeader>
            <DialogTitle>{copyPt.undoPayment}</DialogTitle>
            <DialogDescription>
              {props.payment.method} {copyPt.of} {money(props.payment.totalCents)} {copyPt.in}{" "}
              {formatDateOnlyBR(props.payment.paidOn)}
            </DialogDescription>
          </DialogHeader>
          <SupplierPaymentReversalForm
            {...props}
            first={first}
            pending={mutation.isPending}
            error={failure}
            submit={(reason) => mutation.mutate({ paymentId: props.payment.id, reason })}
          />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export function SupplierPaymentReversalForm({
  payment,
  installmentId,
  close,
  first,
  pending,
  error,
  submit,
}: ReversalProps & {
  first: RefObject<HTMLInputElement | null>;
  pending: boolean;
  error: string;
  submit: (reason: string) => void;
}): ReactElement {
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState("");
  return (
    <form
      noValidate
      className="mt-3 flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const parsed = supplierPaymentReversalSchema.shape.reason.safeParse(reason);
        if (parsed.success) submit(parsed.data);
        else {
          setInvalid(parsed.error.issues[0]!.message);
          first.current?.focus();
        }
      }}
    >
      <DialogBody>
        <FormSection title={copyPt.valuesThatWillBeReopened}>
          <AllocationList allocations={payment.allocations} installmentId={installmentId} />
          <Field>
            <Label htmlFor="supplier-reversal-reason">{copyPt.reasonForReversal}</Label>
            <Input
              ref={first}
              id="supplier-reversal-reason"
              size="sm"
              name="reason"
              required
              autoComplete="off"
              placeholder={copyPt.eGPaymentMadeInDuplicate}
              value={reason}
              invalid={Boolean(invalid)}
              disabled={pending}
              onChange={(event) => {
                setReason(event.target.value);
                setInvalid("");
              }}
            />
            {invalid && <FieldError match>{invalid}</FieldError>}
          </Field>
          {error && <p role="alert">{error}</p>}
        </FormSection>
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" size="sm" type="button" disabled={pending} onClick={close}>
          {copyPt.cancel}
        </Button>
        <Button variant="destructive" size="sm" type="submit" loading={pending}>
          {copyPt.confirmReversal}
        </Button>
      </DialogFooter>
    </form>
  );
}
