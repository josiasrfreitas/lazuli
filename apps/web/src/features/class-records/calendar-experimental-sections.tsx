import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Check, MapPin, Pencil, UserRound, X } from "lucide-react";
import {
  ToastAlert,
  Badge,
  Button,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lazuli/ui";
import { dateLabel, formatLabel, visitLabels, type Candidate } from "~/features/admissions/labels";
import { ExperimentalLeadDetails } from "./experimental-lead-details";
import type { CalendarExperimental } from "./calendar-model";
import styles from "./calendar-experimental-dialog.module.css";

export type ExperimentalVisit = Omit<CalendarExperimental, "date" | "kind"> & {
  kind?: CalendarExperimental["kind"];
  date: string | Date;
  classId?: string | null;
  className?: string;
};
export type VisitRecord = Candidate["visits"][number];
export type VisitStatus = VisitRecord["status"];

export function ExperimentalHeader({
  visit,
  lead,
  status,
  pending,
}: {
  visit: ExperimentalVisit;
  lead: Candidate | undefined;
  status: VisitStatus;
  pending: boolean;
}): ReactElement {
  return (
    <DialogHeader>
      <div className={styles.title}>
        <DialogTitle>{lead?.fullName ?? visit.candidate.fullName}</DialogTitle>
        <Badge variant={statusVariant(status, pending)}>
          {pending ? copyPt.unregisteredAttendance : visitLabels[status]}
        </Badge>
      </div>
      <DialogDescription>
        {copyPt.trialLessonSeparator}{" "}
        {visit.className
          ? formatMessage(copyPt.formatGuestInClass, visit.className)
          : copyPt.individual}
      </DialogDescription>
    </DialogHeader>
  );
}

function statusVariant(status: VisitStatus, pending: boolean): "success" | "warning" | "neutral" {
  if (status === "ATTENDED") return "success";
  if (status === "ABSENT" || pending) return "warning";
  return "neutral";
}

export function ExperimentalFacts({
  visit,
  record,
}: {
  visit: ExperimentalVisit;
  record: VisitRecord | undefined;
}): ReactElement {
  return (
    <dl className={styles.facts}>
      <VisitDateFact visit={visit} record={record} />
      <VisitTeacherFact visit={visit} record={record} />
      <VisitMeetingFact visit={visit} record={record} />
    </dl>
  );
}

function VisitDateFact({
  visit,
  record,
}: {
  visit: ExperimentalVisit;
  record: VisitRecord | undefined;
}): ReactElement {
  return (
    <div>
      <dt>
        <CalendarDays aria-hidden="true" />
        <span className="sr-only">{copyPt.dateAndTime}</span>
      </dt>
      <dd>
        {dateLabel(record?.date ?? visit.date)}
        <span>
          {" "}
          · {record?.startTime ?? visit.startTime}–{record?.endTime ?? visit.endTime}
        </span>
      </dd>
    </div>
  );
}

function VisitTeacherFact({
  visit,
  record,
}: {
  visit: ExperimentalVisit;
  record: VisitRecord | undefined;
}): ReactElement {
  return (
    <div>
      <dt>
        <UserRound aria-hidden="true" />
        {copyPt.teacher}
      </dt>
      <dd>{record?.teacherName ?? visit.teacher?.name ?? copyPt.tbd}</dd>
    </div>
  );
}

function VisitMeetingFact({
  visit,
  record,
}: {
  visit: ExperimentalVisit;
  record: VisitRecord | undefined;
}): ReactElement {
  return (
    <div>
      <dt>
        <MapPin aria-hidden="true" />
        {copyPt.meeting}
      </dt>
      <dd>
        {formatLabel(record?.format ?? visit.format)}
        <span>
          {" "}
          · <ClassVisitLink visit={visit} />
        </span>
      </dd>
    </div>
  );
}

function ClassVisitLink({ visit }: { visit: ExperimentalVisit }): ReactElement {
  if (!visit.classId) return <>{copyPt.individual}</>;
  return (
    <Link className={styles.textLink} href={`/turmas/${visit.classId}`}>
      {visit.className ?? copyPt.viewClass}
      <ArrowUpRight aria-hidden="true" />
    </Link>
  );
}

export function ExperimentalNotes({
  record,
  lead,
}: {
  record: VisitRecord | undefined;
  lead: Candidate | undefined;
}): ReactElement | null {
  if (!hasNotes(record, lead)) return null;
  return (
    <div className={styles.followUp}>
      <Narrative title={copyPt.reasonForCancellation} text={record?.cancellationReason} />
      <Narrative title={copyPt.trialLessonRecord} text={record?.notes} />
      <Narrative title={copyPt.remarksOnTheLead} text={lead?.notes} />
    </div>
  );
}

function hasNotes(record: VisitRecord | undefined, lead: Candidate | undefined): boolean {
  return [record?.notes?.trim(), record?.cancellationReason?.trim(), lead?.notes?.trim()].some(
    Boolean,
  );
}

function Narrative({
  title,
  text,
}: {
  title: string;
  text: string | null | undefined;
}): ReactElement | null {
  if (!text?.trim()) return null;
  return (
    <section className={styles.narrative}>
      <h3>{title}</h3>
      <p>{text}</p>
    </section>
  );
}

export function ExperimentalBodyContent({
  visit,
  record,
  lead,
  onEditContact,
}: {
  visit: ExperimentalVisit;
  record: VisitRecord | undefined;
  lead: Candidate | undefined;
  onEditContact: () => void;
}): ReactElement {
  return (
    <>
      <ExperimentalFacts visit={visit} record={record} />
      {record?.needsReschedule && (
        <ToastAlert variant="warning">
          {copyPt.theMeetingHasChangedOrWithoutLeadRescheduleTrial}
        </ToastAlert>
      )}
      <div className={styles.body}>
        <ExperimentalLeadDetails
          lead={lead}
          candidate={visit.candidate}
          onEditContact={onEditContact}
        />
        <ExperimentalNotes record={record} lead={lead} />
      </div>
    </>
  );
}

export function ExperimentalFooter({
  visit,
  admin,
  status,
  canRecord,
  onClose,
  onRecord,
}: {
  visit: ExperimentalVisit;
  admin: boolean;
  status: VisitStatus;
  canRecord: boolean;
  onClose: () => void;
  onRecord: () => void;
}): ReactElement {
  return (
    <DialogFooter>
      <div className={styles.footer}>
        <div>
          {admin && (
            <Button
              variant="link"
              size="sm"
              nativeButton={false}
              render={<Link href={`/interessados/${visit.candidate.id}`} />}
            >
              {copyPt.openLead}
              <ArrowUpRight aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className={styles.actions}>
          <Button variant="secondary" size="sm" onClick={onClose}>
            <X aria-hidden="true" />
            {copyPt.close}
          </Button>
          {canRecord && <RecordVisitButton status={status} onRecord={onRecord} />}
        </div>
      </div>
    </DialogFooter>
  );
}

function RecordVisitButton({
  status,
  onRecord,
}: {
  status: VisitStatus;
  onRecord: () => void;
}): ReactElement {
  const scheduled = status === "SCHEDULED";
  return (
    <Button size="sm" onClick={onRecord}>
      {scheduled ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}
      {scheduled ? copyPt.registerAttendance : copyPt.editLog}
    </Button>
  );
}
