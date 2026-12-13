"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import { QrCode } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import {
  ToastAlert,
  Button,
  Dialog,
  DialogPortal,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { AttendanceSharePanel } from "./share-panel";
import { AttendanceWindowHistory } from "./window-history";
import { attendanceTime } from "./location";
import { isAdministrativeRole } from "~/lib/access";
export type AttendanceStatus = RouterOutputs["studentAttendance"]["status"];
const DECLARATION_POLL_MS = 5000;
export function StudentAttendanceSection({ sessionId }: { sessionId: string }): ReactElement {
  const [open, setOpen] = useState(false);
  const query = trpc.studentAttendance.status.useQuery(
    { sessionId },
    { refetchInterval: DECLARATION_POLL_MS },
  );
  const count = query.data?.declarations.length ?? 0;
  return (
    <section
      className="grid gap-3 rounded-lg border border-transparent bg-card p-4 teacher:border-border teacher:bg-transparent"
      aria-label={copyPt.statementsOfAttendance}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          {count} {count === 1 ? copyPt.declarationReceived : copyPt.declarationsReceived}{" "}
          {copyPt.bulletConfirmAttendanceAndReportInTheLessonRecord}
        </p>
        <Button variant="secondary" onClick={() => setOpen(true)} disabled={!query.data}>
          <QrCode aria-hidden /> {copyPt.qrCodeAndLink}
        </Button>
      </div>
      {query.error && <ToastAlert variant="destructive">{query.error.message}</ToastAlert>}
      <DeclarationEvidence entries={query.data?.declarations ?? []} />
      {query.data && <AttendanceWindowHistory windows={query.data.windows} />}
      <AttendanceSettingsLink />
      <SharingDialog open={open} setOpen={setOpen} status={query.data} sessionId={sessionId} />
    </section>
  );
}

function SharingDialog({
  open,
  setOpen,
  status,
  sessionId,
}: {
  open: boolean;
  setOpen: (value: boolean) => void;
  status: AttendanceStatus | undefined;
  sessionId: string;
}): ReactElement {
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copyPt.attendanceQrCodeAndLink}</DialogTitle>
            <DialogDescription>
              {copyPt.receiveStatementsWithoutChangingAttendanceReviewResultLessonReport}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="mt-4">
            {status && (
              <AttendanceSharePanel sessionId={sessionId} status={status} disabled={false} />
            )}
          </DialogBody>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function DeclarationEvidence({
  entries,
}: {
  entries: AttendanceStatus["declarations"];
}): ReactElement {
  return (
    <>
      {entries.map((entry) => (
        <p key={entry.id} className="text-caption text-muted-foreground">
          {entry.name} · {attendanceTime(entry.submittedAt)} ·{" "}
          {entry.format === "ONLINE"
            ? copyPt.online
            : formatMessage(
                copyPt.formatInPersonAccuracyMDistanceM,
                entry.accuracy ?? "—",
                entry.distance ?? "—",
              )}
        </p>
      ))}
    </>
  );
}

function AttendanceSettingsLink(): ReactElement | null {
  const me = trpc.me.useQuery();
  if (me.data === undefined || !isAdministrativeRole(me.data.role)) return null;
  return (
    <Link
      href="/ajustes?secao=localizacao"
      className="w-fit text-caption text-interactive hover:underline"
    >
      {copyPt.configureSchoolArea}
    </Link>
  );
}
