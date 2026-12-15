"use client";
import copyPt from "../../../i18n/pt";
import type { ComponentProps, JSX as ReactJSX } from "react";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, History } from "lucide-react";
import type { StudentFinanceSummary } from "@lazuli/domain";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  InlineSkeleton,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { ActivityTimeline } from "~/features/activity/activity-timeline";
import { StudentTreatments } from "~/features/financial-treatments/student-treatments";
import { PaymentBehavior } from "./payment-behavior";
import { StudentPayments } from "./student-payments";

export function FinanceHistoryDialog({
  studentId,
  studentName,
  history,
}: {
  studentId: string;
  studentName: string;
  history: StudentFinanceSummary["history"];
}): ReactJSX.Element {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next, event) => {
        if (pending) event.cancel();
        else setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>
        <History aria-hidden="true" /> {copyPt.history}
      </DialogTrigger>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          className="h-160 md:max-w-3xl"
          data-student-dialog-motion
          showCloseButton={!pending}
        >
          <DialogHeader>
            <DialogTitle>{copyPt.financialHistory}</DialogTitle>
            <DialogDescription>
              {studentName} {copyPt.bulletContractsCollectionsPaymentsAndTreatatives}
            </DialogDescription>
          </DialogHeader>
          {open && (
            <FinanceHistoryContent
              studentId={studentId}
              history={history}
              pending={pending}
              onPendingChange={setPending}
            />
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function FinanceHistoryContent({
  studentId,
  history: punctuality,
  pending,
  onPendingChange,
}: {
  studentId: string;
  history: StudentFinanceSummary["history"];
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
}): ReactJSX.Element {
  const [tab, setTab] = useState("payments");
  const history = trpc.activity.list.useInfiniteQuery(
    { financialStudentId: studentId, area: "FINANCIAL", period: "ALL", pageSize: 25 },
    { getNextPageParam: (page) => page.nextCursor },
  );
  const rows = history.data?.pages.flatMap((page) => page.rows) ?? [];
  return (
    <>
      <FinanceHistoryTabs tab={tab} pending={pending} onChange={setTab} />
      <DialogBody>
        <FinanceHistoryBody
          tab={tab}
          studentId={studentId}
          punctuality={punctuality}
          onPendingChange={onPendingChange}
          activity={
            <FinanceActivityList
              rows={rows}
              isPending={history.isPending}
              isError={history.isError}
              hasNextPage={history.hasNextPage}
              isFetchingNextPage={history.isFetchingNextPage}
              onRetry={() => void history.refetch()}
              onLoadMore={() => void history.fetchNextPage()}
            />
          }
        />
      </DialogBody>
    </>
  );
}

function FinanceHistoryTabs({
  tab,
  pending,
  onChange,
}: {
  tab: string;
  pending: boolean;
  onChange: (tab: string) => void;
}): ReactJSX.Element {
  return (
    <div className="py-4">
      <SegmentedControl
        aria-label={copyPt.financialHistoryType}
        size="sm"
        disabled={pending}
        value={tab}
        onValueChange={(value) => {
          if (value) onChange(value);
        }}
      >
        <SegmentedControlItem value="payments">{copyPt.receipts2}</SegmentedControlItem>
        <SegmentedControlItem value="activity">{copyPt.allActivities}</SegmentedControlItem>
        <SegmentedControlItem value="treatments">
          {copyPt.detailsOfTheTreatises}
        </SegmentedControlItem>
      </SegmentedControl>
    </div>
  );
}

function FinanceHistoryBody({
  tab,
  studentId,
  punctuality,
  onPendingChange,
  activity,
}: {
  tab: string;
  studentId: string;
  punctuality: StudentFinanceSummary["history"];
  onPendingChange: (pending: boolean) => void;
  activity: ReactJSX.Element;
}): ReactJSX.Element {
  if (tab === "payments")
    return (
      <div className="grid gap-4 pb-2">
        <StudentPayments studentId={studentId} onPendingChange={onPendingChange} />
        {punctuality.settledCount > 0 && <PaymentBehavior history={punctuality} />}
        <Button
          className="justify-self-end"
          variant="link"
          size="inline"
          nativeButton={false}
          render={<Link href={`/recebiveis?aluno=${studentId}`} />}
        >
          {copyPt.seeRecoveriesInReceipts} <ArrowUpRight aria-hidden="true" />
        </Button>
      </div>
    );
  if (tab === "treatments") return <StudentTreatments studentId={studentId} />;
  return activity;
}

function FinanceActivityList({
  rows,
  isPending,
  isError,
  hasNextPage,
  isFetchingNextPage,
  onRetry,
  onLoadMore,
}: {
  rows: ComponentProps<typeof ActivityTimeline>["rows"];
  isPending: boolean;
  isError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onRetry: () => void;
  onLoadMore: () => void;
}): ReactJSX.Element {
  return (
    <div className="grid gap-5 pb-2">
      {isPending && <InlineSkeleton className="h-48 w-full" />}
      {isError && (
        <div role="alert" className="grid gap-2">
          {copyPt.couldNotLoadFinancialHistory}
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {copyPt.tryAgain2}
          </Button>
        </div>
      )}
      {!isPending && !isError && rows.length === 0 && (
        <p className="py-6 text-caption text-muted-foreground">
          {copyPt.noFinancialActivityRecordedForThisStudent}
        </p>
      )}
      {rows.length > 0 && <ActivityTimeline rows={rows} />}
      {hasNextPage && (
        <Button variant="secondary" size="sm" disabled={isFetchingNextPage} onClick={onLoadMore}>
          {isFetchingNextPage ? copyPt.loadingProgress : copyPt.loadMoreActivities}
        </Button>
      )}
    </div>
  );
}
