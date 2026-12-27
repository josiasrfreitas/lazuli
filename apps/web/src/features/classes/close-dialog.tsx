"use client";
import copyPt from "../../i18n/pt";
import { useRef, useState, type FormEvent, type ReactElement, type RefObject } from "react";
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
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import styles from "./close-dialog.module.css";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";

type CloseReason = "SUSPENDED" | "DROPPED" | "COMPLETED";
const REASONS: readonly [CloseReason, string][] = [
  ["SUSPENDED", copyPt.pause2],
  ["DROPPED", copyPt.endAction],
  ["COMPLETED", copyPt.closeCompleted],
];
const HELP: Record<CloseReason, string> = {
  SUSPENDED: copyPt.theStudentLeavesActiveListDateResumeLinkLater,
  DROPPED: copyPt.theBondWithThisClassEndsOnThatDate,
  COMPLETED: copyPt.closeCompletedHelp,
};
type CloseInput = {
  enrollmentId: string;
  classId: string;
  studentName: string;
  initialReason: CloseReason;
  onDone: () => void;
};
type CloseState = {
  reason: CloseReason;
  setReason: (value: CloseReason) => void;
  confirmation: string;
  setConfirmation: (value: string) => void;
  confirmed: boolean;
  date: string;
  setDate: (value: string) => void;
  error: string | null;
  popup: RefObject<HTMLDivElement | null>;
  pending: boolean;
  submit: (event: FormEvent<HTMLFormElement>) => void;
};
const normalize = (value: string): string =>
  value.normalize("NFC").trim().replaceAll(/\s+/gu, " ").toLocaleLowerCase("pt-BR");
function useCloseState(input: CloseInput): CloseState {
  const [reason, setReason] = useState<CloseReason>(input.initialReason);
  const [typed, saveDate] = useState("");
  // Only today: a conclusion cannot be scheduled.
  const date = reason === "COMPLETED" ? formatDateOnlyBR(toDateOnlySaoPaulo(new Date())) : typed;
  const [confirmation, setConfirmation] = useState("");
  const confirmed = normalize(confirmation) === normalize(input.studentName);
  const [error, setError] = useState<string | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const utils = trpc.useUtils();
  const close = trpc.enrollment.close.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.classes.byId.invalidate({ id: input.classId }),
        utils.classes.roster.invalidate({ id: input.classId }),
        utils.classes.rosterAverages.invalidate({ id: input.classId }),
        utils.classes.actions.invalidate({ id: input.classId }),
        utils.classes.list.invalidate(),
      ]);
      input.onDone();
    },
    onError: (cause) => setError(cause.message),
  });
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (close.isPending || !confirmed) return;
    const iso = parseDateBR(date);
    if (!iso) {
      setError(copyPt.enterAValidDate);
      return;
    }
    close.mutate({ enrollmentId: input.enrollmentId, reason, effectiveDate: new Date(iso) });
  }
  return {
    reason,
    setReason: (value) => {
      setReason(value);
      setError(null);
    },
    confirmation,
    setConfirmation,
    confirmed,
    date,
    setDate: (value) => {
      saveDate(maskDateBR(value));
      setError(null);
    },
    error,
    popup,
    pending: close.isPending,
    submit,
  };
}
function CloseFields({ state }: { state: CloseState }): ReactElement {
  return (
    <div className={styles.fields}>
      <Field>
        <Label>{copyPt.action}</Label>
        <SegmentedControl
          aria-label={copyPt.linkAction}
          size="sm"
          disabled={state.pending}
          value={state.reason}
          onValueChange={(value) => {
            const chosen = REASONS.find(([reason]) => reason === value);
            if (chosen) state.setReason(chosen[0]);
          }}
        >
          {REASONS.map(([reason, label]) => (
            <SegmentedControlItem key={reason} value={reason}>
              {label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </Field>
      <Field render={<div className={styles.date} />}>
        <Label htmlFor="effectiveDate">{copyPt.effectiveDate}</Label>
        <Input
          id="effectiveDate"
          name="effectiveDate"
          autoComplete="off"
          inputMode="numeric"
          placeholder={copyPt.ddMmYyyyLabel}
          size="sm"
          value={state.date}
          disabled={state.pending || state.reason === "COMPLETED"}
          aria-describedby="membership-effective-help"
          invalid={Boolean(state.error)}
          onChange={(event) => state.setDate(event.target.value)}
        />
        {state.error && <FieldError match>{state.error}</FieldError>}
      </Field>
    </div>
  );
}
function CloseForm(input: CloseInput): ReactElement {
  const state = useCloseState(input);
  return (
    <DialogContent
      className="md:max-w-md"
      motion="subtle"
      initialFocus={() =>
        state.popup.current?.querySelector<HTMLInputElement>('input[name="effectiveDate"]') ?? true
      }
      ref={state.popup}
    >
      <DialogHeader>
        <DialogTitle>
          {state.reason === "SUSPENDED" ? copyPt.pauseBond : copyPt.closeBond}
        </DialogTitle>
        <DialogDescription>{input.studentName}</DialogDescription>
      </DialogHeader>
      <DialogBody className="mt-4">
        <form id="close-enrollment-form" noValidate onSubmit={state.submit}>
          <CloseFields state={state} />
          <p id="membership-effective-help" className={styles.help}>
            {HELP[state.reason]}
          </p>
          <p className={styles.note}>{copyPt.gradesPlansAndChargesRemainAsTheyAre}</p>
          <Field render={<div className={styles.confirmation} />}>
            <Label htmlFor="confirm-student">{copyPt.enterTheFullNameOfTheStudentToConfirm}</Label>
            <Input
              id="confirm-student"
              name="confirmStudent"
              autoComplete="off"
              placeholder={input.studentName}
              size="sm"
              value={state.confirmation}
              disabled={state.pending}
              onChange={(event) => state.setConfirmation(event.target.value)}
            />
          </Field>
        </form>
      </DialogBody>
      <DialogFooter>
        <Button
          size="sm"
          type="button"
          variant="secondary"
          disabled={state.pending}
          onClick={input.onDone}
        >
          {copyPt.cancel}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          type="submit"
          form="close-enrollment-form"
          disabled={state.pending || !state.confirmed}
        >
          {closeButtonLabel(state)}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
export function CloseMembershipDialog({
  enrollment,
  classId,
  initialReason = "SUSPENDED",
  onOpenChange,
}: {
  enrollment: { id: string; studentName: string } | null;
  classId: string;
  /** What the button that opened it promised. */
  initialReason?: CloseReason;
  onOpenChange: (value: boolean) => void;
}): ReactElement {
  return (
    <Dialog open={enrollment !== null} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogBackdrop />
        {enrollment && (
          <CloseForm
            enrollmentId={enrollment.id}
            classId={classId}
            initialReason={initialReason}
            studentName={enrollment.studentName}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogPortal>
    </Dialog>
  );
}

function closeButtonLabel(state: CloseState): string {
  if (state.pending) return copyPt.savingEllipsis;
  return state.reason === "SUSPENDED" ? copyPt.pauseBond : copyPt.closeBond;
}
