"use client";

import { useMemo, useRef, useState, type ReactElement, type Ref } from "react";

import { CircleCheck } from "lucide-react";

import {
  BalanceStrip,
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  InlineSkeleton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toastManager,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import { balanceRows, type Totals } from "./balance";
import { offerUndo, useFailure, type Selection } from "./commands";
import { counted, dayMonth, mayConfirm, type Board, type Person } from "./model";
import { RecordSections, ReviewSections, sectionsOf } from "./review-sections";

/** What a review covers: rooms, some people, or the whole school when both are left out. */
export type Review = {
  title: string;
  roomIds?: string[];
  studentIds?: string[];
  only: "balance" | "confirm";
};

const NOW = "now";
const hour = (at: Date | string): string =>
  new Date(at).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });

const covered =
  ({ roomIds, studentIds }: Review) =>
  (person: Person): boolean =>
    (!roomIds || (person.roomId !== null && roomIds.includes(person.roomId))) &&
    (!studentIds || studentIds.includes(person.studentId));

type Check = {
  id: string;
  createdAt: Date | string;
  day: string;
  balance: Totals | null;
  recordedBy: { name: string } | null;
};

function Moments({
  checks,
  value,
  onChange,
}: {
  checks: readonly Check[];
  value: string;
  onChange: (id: string) => void;
}): ReactElement {
  const items = [
    { value: NOW, label: copyPt.today },
    ...checks.map((check) => ({
      value: check.id,
      label: `${dayMonth(check.day)} ${hour(check.createdAt)}, ${check.recordedBy?.name ?? ""}`,
    })),
  ];
  return (
    <Select
      items={items}
      onValueChange={(next: string | null) => onChange(next ?? NOW)}
      value={value}
    >
      <SelectTrigger aria-label={copyPt.renewalBalanceOf} className="w-64" size="sm">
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
}

type Step = "check" | "running" | "done";

function useConfirm(semesterId: string, review: Review) {
  const utils = trpc.useUtils();
  const failure = useFailure();
  const check = trpc.semesterOrganization.central.check.useMutation();
  const undo = trpc.semesterOrganization.central.decide.useMutation();
  const scope = {
    semesterId,
    ...(review.roomIds ? { roomIds: review.roomIds } : {}),
    ...(review.studentIds ? { studentIds: review.studentIds } : {}),
  };
  return async (selection: Selection): Promise<boolean> => {
    try {
      const { changes } = await check.mutateAsync({ ...scope, selection });
      void utils.semesterOrganization.central.invalidate();
      offerUndo(
        changes.length > 0
          ? counted(changes.length, [copyPt.renewalOneConfirmed, copyPt.renewalManyConfirmed])
          : copyPt.renewalCheckSaved,
        () =>
          void undo
            .mutateAsync({ semesterId, action: "undo", selection: changes })
            .then(() => {
              void utils.semesterOrganization.central.invalidate();
              toastManager.add({ title: copyPt.renewalUndone, type: "job-success" });
            })
            .catch(failure),
      );
      return true;
    } catch (error) {
      failure(error);
      return false;
    }
  };
}

function ReviewContent({
  board,
  review,
  semesterId,
  titleRef,
  close,
}: {
  board: Board;
  review: Review;
  semesterId: string;
  titleRef: Ref<HTMLHeadingElement>;
  close: () => void;
}): ReactElement {
  const [moment, setMoment] = useState(NOW);
  const [query, setQuery] = useState("");
  const [step, setStep] = useState<Step>("check");
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const sections = useMemo(() => sectionsOf(board.people.filter(covered(review))), [board, review]);
  // People picked by hand were chosen on purpose: the ones left out come already included.
  const [added, setAdded] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        review.studentIds
          ? sections.out.filter((seat) => mayConfirm(seat.person)).map((seat) => seat.person.id)
          : [],
      ),
  );
  const confirm = useConfirm(semesterId, review);
  const balance = review.only === "balance";
  const checks = trpc.semesterOrganization.central.checks.useQuery(
    { semesterId },
    { enabled: balance },
  );
  const preview = trpc.semesterOrganization.central.preview.useQuery({
    semesterId,
    ...(review.roomIds ? { roomIds: review.roomIds } : {}),
    ...(review.studentIds ? { studentIds: review.studentIds } : {}),
  });
  const record = checks.data?.find((check) => check.id === moment);
  const chosen = [
    ...sections.ready.filter((seat) => !removed.has(seat.person.id)),
    ...sections.out.filter((seat) => added.has(seat.person.id) && mayConfirm(seat.person)),
  ].map(({ person }) => ({ id: person.id, version: person.version }));
  const editable = step === "check" && !balance;
  const shown = record ?? preview.data;
  const totals = shown?.balance;
  const run = async (): Promise<void> => {
    setStep("running");
    setStep((await confirm(chosen)) ? "done" : "check");
  };
  const heading =
    step === "done"
      ? formatMessage(copyPt.renewalConfirmedOf, review.title)
      : balance
        ? copyPt.renewalBalance
        : formatMessage(copyPt.renewalCheckOf, review.title);
  return (
    <>
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <DialogTitle className="outline-none" ref={titleRef} tabIndex={-1}>
            {heading}
          </DialogTitle>
          {step === "done" && (
            <CircleCheck aria-hidden="true" className="lz-arrive size-5 text-success" />
          )}
          {balance && (checks.data?.length ?? 0) > 0 && (
            <Moments checks={checks.data ?? []} onChange={setMoment} value={moment} />
          )}
          {!record && (
            <Input
              aria-label={copyPt.renewalSearchList}
              autoComplete="off"
              className="ml-auto w-48"
              name="review-search"
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder={copyPt.search}
              size="sm"
              type="search"
              value={query}
            />
          )}
        </div>
      </DialogHeader>
      <DialogBody>
        {/* On a phone the sum scrolls away, or the list would have no room. */}
        <div className="z-2 bg-popover pt-4 pb-2 md:sticky md:top-0">
          {totals ? (
            <BalanceStrip key={moment} rows={balanceRows(board, totals, shown.day)} />
          ) : shown ? (
            <p className="text-control text-muted-foreground">{shown.reason}</p>
          ) : (
            <InlineSkeleton className="h-28 w-full" shape="block" />
          )}
        </div>
        {record && <RecordSections people={board.people} record={record} rooms={board.rooms} />}
        {!record && (
          <ReviewSections
            added={added}
            editable={editable}
            query={query}
            removed={removed}
            rooms={board.rooms}
            sections={sections}
            setAdded={setAdded}
            setRemoved={setRemoved}
          />
        )}
      </DialogBody>
      <DialogFooter className="mt-4">
        {step === "done" || balance ? (
          <Button onClick={close} size="sm">
            {copyPt.close}
          </Button>
        ) : (
          <>
            <DialogClose
              disabled={step === "running"}
              render={<Button size="sm" variant="secondary" />}
            >
              {copyPt.back2}
            </DialogClose>
            <Button
              aria-live="polite"
              className="min-w-36 tabular-nums"
              disabled={step === "running" || chosen.length === 0}
              onClick={() => void run()}
              size="sm"
            >
              {step === "running"
                ? copyPt.sending
                : formatMessage(copyPt.renewalConfirmPerson, chosen.length)}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}

/**
 * Who stays, leaves and arrives, and the sum, before anything is confirmed. The sums come from
 * the server; the screen only sorts people by what the server says of them. One dialog only.
 */
export function ReviewDialog({
  board,
  review,
  semesterId,
  onClose,
}: {
  board: Board | undefined;
  review: Review | null;
  semesterId: string;
  onClose: () => void;
}): ReactElement {
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <Dialog onOpenChange={(open) => !open && onClose()} open={review !== null && !!board}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="h-[calc(100dvh-4rem)] md:max-w-5xl" initialFocus={title}>
          {review && board && (
            <ReviewContent
              key={JSON.stringify(review)}
              board={board}
              close={onClose}
              review={review}
              semesterId={semesterId}
              titleRef={title}
            />
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
