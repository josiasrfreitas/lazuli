import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import Link from "next/link";
import { ClassRecordTrigger } from "~/features/class-records/class-record-trigger";
import { CalendarDays, History, MapPin, UserRound } from "lucide-react";
import { Button, DialogDescription, DialogHeader, DialogTitle } from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";
import { AppointmentBadge, purposes, type Appointment } from "./shared";
import { AppointmentAccount } from "./appointment-account";
import { appointmentChanges } from "./appointment-history-changes";
import styles from "./student-appointment-dialog.module.css";

const stamp = (value: string | Date): string =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));

export function AppointmentDialogHeader({
  data,
  admin,
  onOpenLesson,
}: {
  data: Appointment;
  admin: boolean;
  onOpenLesson?: ((id: string) => void) | undefined;
}): ReactJSX.Element {
  const row = data.snapshot;
  return (
    <DialogHeader>
      <div className={styles.headingRow}>
        <div className={styles.title}>
          <DialogTitle>
            {admin ? (
              <Link href={`/alunos/${row.student.id}`} className={styles.studentLink}>
                {row.student.name}
              </Link>
            ) : (
              row.student.name
            )}
          </DialogTitle>
          <AppointmentBadge status={row.status} rescheduled={Boolean(data.rescheduledToId)} />
        </div>
        <DialogDescription>{purposes[row.purpose]}</DialogDescription>
      </div>
      <AppointmentFacts row={row} onOpenLesson={onOpenLesson} />
    </DialogHeader>
  );
}

function AppointmentFacts({
  row,
  onOpenLesson,
}: {
  row: Appointment["snapshot"];
  onOpenLesson: ((id: string) => void) | undefined;
}): ReactJSX.Element {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>
          <CalendarDays aria-hidden="true" />
          <span className="sr-only">{copyPt.dateAndTime}</span>
        </dt>
        <dd>
          {formatDateOnlyBR(row.date)}
          <span className={styles.factDetail}>
            {" "}
            · {row.startTime}–{row.endTime}
          </span>
        </dd>
      </div>
      <div>
        <dt>
          <UserRound aria-hidden="true" />
          {copyPt.teacher}
        </dt>
        <dd>{row.teacher?.name ?? copyPt.tbd}</dd>
      </div>
      <AppointmentMeetingFact row={row} onOpenLesson={onOpenLesson} />
    </dl>
  );
}

function AppointmentMeetingFact({
  row,
  onOpenLesson,
}: {
  row: Appointment["snapshot"];
  onOpenLesson: ((id: string) => void) | undefined;
}): ReactJSX.Element {
  let lesson: ReactJSX.Element | string = "Individual";
  if (row.targetClassSessionId) {
    lesson = onOpenLesson ? (
      <Button variant="link" size="sm" onClick={() => onOpenLesson(row.targetClassSessionId!)}>
        {row.targetClassName} {copyPt.bulletOpenLesson}
      </Button>
    ) : (
      <ClassRecordTrigger sessionId={row.targetClassSessionId}>
        {row.targetClassName} {copyPt.bulletOpenLesson}
      </ClassRecordTrigger>
    );
  }
  return (
    <div>
      <dt>
        <MapPin aria-hidden="true" /> {copyPt.meeting}
      </dt>
      <dd>
        {row.format === "IN_PERSON" ? copyPt.inPerson : copyPt.online}
        <span className={styles.factDetail}> · {lesson}</span>
      </dd>
    </div>
  );
}

const events: Record<string, string> = {
  SCHEDULED: copyPt.scheduled,
  IMPORTED: copyPt.importedRegistry,
  RESCHEDULED: copyPt.rescheduled,
  CANCELLED: copyPt.cancelled,
  CORRECTED: copyPt.logChanged,
  RECORDED: copyPt.serviceRecorded,
};

export function AppointmentDialogHistory({ data }: { data: Appointment }): ReactJSX.Element {
  const revisions = [...data.history].toSorted((left, right) => right.version - left.version);
  return (
    <details className={styles.disclosure}>
      <summary>
        <History aria-hidden="true" />
        {copyPt.changeHistory} <span>{revisions.length}</span>
      </summary>
      <p className={styles.attribution}>
        {copyPt.scheduledBy} {data.snapshot.scheduledBy?.name ?? copyPt.unregisteredAuthor} ·{" "}
        {stamp(data.snapshot.scheduledAt)}
      </p>
      <ol className={styles.history}>
        {revisions.length === 0 && <li>{copyPt.thereAreNoRegisteredChangesForThisAppointment}</li>}
        {revisions.map((revision, index) => (
          <AppointmentHistoryItem
            key={revision.id}
            revision={revision}
            previous={revisions[index + 1]}
          />
        ))}
      </ol>
    </details>
  );
}

function AppointmentHistoryItem({
  revision,
  previous,
}: {
  revision: Appointment["history"][number];
  previous: Appointment["history"][number] | undefined;
}): ReactJSX.Element {
  const changes = previous ? appointmentChanges(previous.snapshot, revision.snapshot) : [];
  return (
    <li>
      <strong>{events[revision.kind] ?? revision.kind}</strong>
      <p className={styles.attribution}>
        {stamp(revision.at)} · {revision.author?.name ?? copyPt.unregisteredAuthor}
      </p>
      {revision.reason && <p className="whitespace-pre-wrap text-sm">{revision.reason}</p>}
      <p className={styles.attribution}>
        {formatDateOnlyBR(revision.snapshot.date)} · {revision.snapshot.startTime}–
        {revision.snapshot.endTime}
      </p>
      <AppointmentAccount row={revision.snapshot} rescheduled={revision.kind === "RESCHEDULED"} />
      {changes.length > 0 && (
        <dl className={styles.changes}>
          {changes.map((change) => (
            <div key={change.label}>
              <dt>{change.label}</dt>
              <dd>
                {change.before} → {change.after}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
