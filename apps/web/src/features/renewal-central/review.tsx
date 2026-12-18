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
import { offerUndo, failureOf, useFailure, type Selection } from "./commands";
import { counted, dayMonth, mayConfirm, type Board, type Person } from "./model";
import { RecordSections, ReviewSections, sectionsOf, type Sections } from "./review-sections";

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

const scopeOf = ({
  roomIds,
  studentIds,
}: Review): { roomIds?: string[]; studentIds?: string[] } => ({
  ...(roomIds ? { roomIds } : {}),
  ...(studentIds ? { studentIds } : {}),
});

function useConfirm(
  semesterId: string,
  review: Review,
): (selection: Selection) => Promise<boolean> {
  const utils = trpc.useUtils();
  const failure = useFailure();
  const check = trpc.semesterOrganization.central.check.useMutation();
  const undo = trpc.semesterOrganization.central.decide.useMutation();
  const scope = { semesterId, ...scopeOf(review) };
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
            .catch((error: Error) => failure(error)),
      );
      return true;
    } catch (error) {
      failure(failureOf(error instanceof Error ? error : null));
      return false;
    }
  };
}

function headingOf(step: Step, review: Review): string {
  if (step === "done") return formatMessage(copyPt.renewalConfirmedOf, review.title);
  if (review.only === "balance") return copyPt.renewalBalance;
  return formatMessage(copyPt.renewalCheckOf, review.title);
}

/** Who the team keeps in the confirmation and who it adds, over what the server says of each. */
type Choice = {
  sections: Sections;
  removed: ReadonlySet<string>;
  setRemoved: (ids: ReadonlySet<string>) => void;
  added: ReadonlySet<string>;
  setAdded: (ids: ReadonlySet<string>) => void;
  chosen: Selection;
};
function useChoice(board: Board, review: Review): Choice {
  const sections = useMemo(() => sectionsOf(board.people.filter(covered(review))), [board, review]);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  // People picked by hand were chosen on purpose: the ones left out come already included.
  const [added, setAdded] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        review.studentIds
          ? sections.out.filter((seat) => mayConfirm(seat.person)).map((seat) => seat.person.id)
          : [],
      ),
  );
  const chosen = [
    ...sections.ready.filter((seat) => !removed.has(seat.person.id)),
    ...sections.out.filter((seat) => added.has(seat.person.id) && mayConfirm(seat.person)),
  ].map(({ person }) => ({ id: person.id, version: person.version }));
  return { sections, removed, setRemoved, added, setAdded, chosen };
}

type Shown = { day: string; balance: Totals | null; reason: string | null } | undefined;

function Sum({
  board,
  shown,
  moment,
}: {
  board: Board;
  shown: Shown;
  moment: string;
}): ReactElement {
  if (!shown) return <InlineSkeleton className="h-28 w-full" shape="block" />;
  if (!shown.balance) return <p className="text-control text-muted-foreground">{shown.reason}</p>;
  return (
    <BalanceStrip
      key={moment}
      rows={balanceRows(board, { totals: shown.balance, day: shown.day })}
    />
  );
}

function Footer({
  step,
  balance,
  amount,
  close,
  run,
}: {
  step: Step;
  balance: boolean;
  amount: number;
  close: () => void;
  run: () => void;
}): ReactElement {
  if (step === "done" || balance)
    return (
      <Button onClick={close} size="sm">
        {copyPt.close}
      </Button>
    );
  const running = step === "running";
  return (
    <>
      <DialogClose disabled={running} render={<Button size="sm" variant="secondary" />}>
        {copyPt.back2}
      </DialogClose>
      <Button
        aria-live="polite"
        className="min-w-36 tabular-nums"
        disabled={running || amount === 0}
        onClick={run}
        size="sm"
      >
        {running ? copyPt.sending : formatMessage(copyPt.renewalConfirmPerson, amount)}
      </Button>
    </>
  );
}

function Search({
  query,
  setQuery,
}: {
  query: string;
  setQuery: (query: string) => void;
}): ReactElement {
  return (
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
  );
}

type ContentProps = {
  board: Board;
  review: Review;
  semesterId: string;
  titleRef: Ref<HTMLHeadingElement>;
  close: () => void;
};

function ReviewContent({ board, review, semesterId, titleRef, close }: ContentProps): ReactElement {
  const [moment, setMoment] = useState(NOW);
  const [query, setQuery] = useState("");
  const [step, setStep] = useState<Step>("check");
  const choice = useChoice(board, review);
  const confirm = useConfirm(semesterId, review);
  const balance = review.only === "balance";
  const checks = trpc.semesterOrganization.central.checks.useQuery(
    { semesterId },
    { enabled: balance },
  );
  const preview = trpc.semesterOrganization.central.preview.useQuery({
    semesterId,
    ...scopeOf(review),
  });
  const record = checks.data?.find((check) => check.id === moment);
  const run = async (): Promise<void> => {
    setStep("running");
    setStep((await confirm(choice.chosen)) ? "done" : "check");
  };
  return (
    <>
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <DialogTitle className="outline-none" ref={titleRef} tabIndex={-1}>
            {headingOf(step, review)}
          </DialogTitle>
          {step === "done" && (
            <CircleCheck aria-hidden="true" className="lz-arrive size-5 text-success" />
          )}
          {balance && checks.data && checks.data.length > 0 && (
            <Moments checks={checks.data} onChange={setMoment} value={moment} />
          )}
          {!record && <Search query={query} setQuery={setQuery} />}
        </div>
      </DialogHeader>
      <DialogBody>
        {/* On a phone the sum scrolls away, or the list would have no room. */}
        <div className="z-2 bg-popover pt-4 pb-2 md:sticky md:top-0">
          <Sum board={board} moment={moment} shown={record ?? preview.data} />
        </div>
        {record ? (
          <RecordSections people={board.people} record={record} rooms={board.rooms} />
        ) : (
          <ReviewSections
            {...choice}
            editable={step === "check" && !balance}
            query={query}
            rooms={board.rooms}
          />
        )}
      </DialogBody>
      <DialogFooter className="mt-4">
        <Footer
          amount={choice.chosen.length}
          balance={balance}
          close={close}
          run={() => void run()}
          step={step}
        />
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
