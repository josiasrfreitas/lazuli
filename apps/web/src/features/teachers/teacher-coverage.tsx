"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import Link from "next/link";
import { useState, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import {
  ToastAlert,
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
  InlineSkeleton,
  Pagination,
} from "@lazuli/ui";
import { trpc, type QueryResult } from "~/lib/trpc";
import { dateLabel } from "./format";
import { formatFormat } from "../classes/labels";
import { MeetingDialog, type Meeting } from "./meeting-dialog";
import { purposes } from "../appointments/shared";

const COVERAGE_PAGE_SIZE = 25;
type CoverageData = RouterOutputs["teachers"]["uncovered"];
type CoverageProps = { back: string };

export function TeacherCoverage({ back }: CoverageProps): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="compact-responsive" onClick={() => setOpen(true)}>
        {copyPt.teachersPending}
      </Button>
      {open && <CoverageDialog back={back} onClose={() => setOpen(false)} />}
    </>
  );
}

type CoverageDialogProps = CoverageProps & { onClose: () => void };
function CoverageDialog({ back, onClose }: CoverageDialogProps): ReactElement {
  const [page, setPage] = useState(1);
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const query = trpc.teachers.uncovered.useQuery({ page, pageSize: COVERAGE_PAGE_SIZE });
  if (meeting)
    return <MeetingDialog meeting={meeting} back={back} onClose={() => setMeeting(null)} />;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copyPt.teachersPending}</DialogTitle>
            <DialogDescription>
              {copyPt.unassignedLessonsAppointmentsOpenLessonAssignAppointmentAvailableTeacher}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="my-5">
            <CoverageResults query={query} onOpen={setMeeting} />
          </DialogBody>
          <CoverageFooter data={query.data} setPage={setPage} onClose={onClose} />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

type CoverageFooterProps = {
  data: CoverageData | undefined;
  setPage: (page: number) => void;
  onClose: () => void;
};
function CoverageFooter({ data, setPage, onClose }: CoverageFooterProps): ReactElement {
  return (
    <DialogFooter>
      {data && (
        <Pagination
          page={data.page}
          pageCount={data.pageCount}
          onPageChange={setPage}
          label={copyPt.toDoPagetion}
        />
      )}
      <Button variant="secondary" size="compact-responsive" onClick={onClose}>
        {copyPt.close}
      </Button>
    </DialogFooter>
  );
}

type CoverageResultsProps = {
  query: QueryResult<CoverageData>;
  onOpen: (meeting: Meeting) => void;
};
function CoverageResults({ query, onOpen }: CoverageResultsProps): ReactElement {
  if (query.isError)
    return (
      <ToastAlert variant="destructive">
        <p>{copyPt.unableToLoadToDos}</p>
        <Button variant="secondary" size="compact-responsive" onClick={() => void query.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  if (!query.data || query.isFetching)
    return (
      <p role="status">
        {copyPt.loadingToDos} <InlineSkeleton />
      </p>
    );
  if (query.data.rows.length === 0)
    return <p role="status">{copyPt.noOutstandingFacultyMeetings}</p>;
  return (
    <ul className="divide-y divide-border">
      {query.data.rows.map((row) =>
        row.kind === "CLASS" ? (
          <CoverageRow key={row.id} meeting={row} onOpen={onOpen} />
        ) : (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="grid gap-1">
              <p className="text-control font-semibold">
                {row.studentName} · {purposes[row.purpose]}
              </p>
              <p className="text-caption text-muted-foreground">
                {dateLabel(row.date)} · {row.startTime}–{row.endTime} · {formatFormat(row.format)}
              </p>
            </div>
            <Button
              variant="secondary"
              size="compact-responsive"
              nativeButton={false}
              render={<Link href={`/atendimentos/${row.id}`} />}
            >
              {copyPt.rescheduleAppointment}
            </Button>
          </li>
        ),
      )}
    </ul>
  );
}

type CoverageRowProps = { meeting: Meeting; onOpen: (meeting: Meeting) => void };
function CoverageRow({ meeting, onOpen }: CoverageRowProps): ReactElement {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="grid gap-1">
        <p className="text-control font-semibold">{meeting.classCode}</p>
        <p className="text-caption text-muted-foreground">
          {dateLabel(meeting.date)} · {meeting.startTime}–{meeting.endTime} ·{" "}
          {formatFormat(meeting.format)}
        </p>
      </div>
      <Button
        variant="secondary"
        size="compact-responsive"
        onClick={() => onOpen(meeting)}
        aria-label={formatMessage(
          copyPt.formatCoverForOnAt,
          meeting.classCode,
          dateLabel(meeting.date),
          meeting.startTime,
        )}
      >
        {copyPt.coverLesson}
      </Button>
    </li>
  );
}
