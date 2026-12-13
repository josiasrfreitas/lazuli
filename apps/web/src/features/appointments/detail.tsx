"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, Pencil, X } from "lucide-react";
import { Alert, Button, Tabs, TabsList, TabsTab } from "@lazuli/ui";
import { appointmentCancelSchema, type AppointmentSnapshot } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import { ClassRecordTrigger } from "~/features/class-records/class-record-trigger";
import { RecordState } from "~/features/class-records/shared";
import { NarrativeField, TaskDialog, useValidation } from "~/features/shared/task-form";
import { AppointmentAccount } from "./appointment-account";
import { AppointmentRecordForm } from "./record-form";
import { ScheduleAppointmentDialog } from "./schedule-dialog";
import { AppointmentBadge, purposes, useAppointmentRefresh, type Appointment } from "./shared";
import { isAdministrativeRole } from "~/lib/access";

const APPOINTMENT_REFRESH_INTERVAL_MS = 30_000;
const MISSING_AUTHOR = copyPt.unregisteredAuthorship;
const HISTORY_KIND_LABELS: Record<string, string> = {
  SCHEDULED: copyPt.appointment,
  IMPORTED: copyPt.previousLog,
  RESCHEDULED: copyPt.rescheduling,
  CANCELLED: copyPt.cancellation,
  CORRECTED: copyPt.correction,
};

const stamp = (value: string | Date): string =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
export function AppointmentDetailPage({ id }: { id: string }): ReactJSX.Element {
  const query = trpc.appointments.detail.useQuery(
    { id },
    {
      retry: false,
      refetchInterval: (current) =>
        current.state.data?.snapshot.status === "SCHEDULED"
          ? APPOINTMENT_REFRESH_INTERVAL_MS
          : false,
    },
  );
  const me = trpc.me.useQuery();
  const admin = me.data !== undefined && isAdministrativeRole(me.data.role);
  return (
    <div className="mx-auto grid h-full w-full max-w-6xl content-start gap-6 overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div>
        <Button variant="ghost" size="sm" nativeButton={false} render={<Link href="/aulas" />}>
          <ArrowLeft />
          {copyPt.schedule}
        </Button>
      </div>
      <RecordState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {query.data && <AppointmentContent key={id} data={query.data} admin={admin} />}
    </div>
  );
}
export function AppointmentContent({
  data,
  admin,
  embedded = false,
}: {
  data: Appointment;
  admin: boolean;
  embedded?: boolean;
}): ReactJSX.Element {
  const row = data.snapshot;
  const [view, setView] = useState("record");
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<"cancel" | "reschedule" | null>(null);
  const editable = !data.restriction && (row.status === "SCHEDULED" || editing);
  return (
    <>
      <AppointmentDetailHeader
        data={data}
        admin={admin}
        embedded={embedded}
        editing={editing}
        onAction={setAction}
        onEdit={() => {
          setEditing(true);
          setView("record");
        }}
      />
      <AppointmentDetailNotices data={data} />
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-3">
        <AppointmentDetailAside data={data} admin={admin} embedded={embedded} />
        <AppointmentRecordSection
          data={data}
          editable={editable}
          view={view}
          setView={setView}
          onFinishEditing={() => setEditing(false)}
        />
      </div>
      {action === "cancel" && <CancelAppointmentDialog row={row} onClose={() => setAction(null)} />}
      {action === "reschedule" && (
        <ScheduleAppointmentDialog previous={row} onClose={() => setAction(null)} />
      )}
    </>
  );
}

function AppointmentDetailNotices({ data }: { data: Appointment }): ReactJSX.Element {
  const row = data.snapshot;
  return (
    <>
      {row.version === 0 && (
        <Alert>
          {copyPt.registrationPriorVisitsUnregisteredInformationRemainsAssociationVerifiedOrigin}
        </Alert>
      )}
      {data.restriction && (
        <Alert>
          {data.restriction}
          {row.cancellationReason ? ` ${row.cancellationReason}` : ""}
        </Alert>
      )}
    </>
  );
}

function AppointmentDetailHeader({
  data,
  admin,
  embedded,
  editing,
  onAction,
  onEdit,
}: {
  data: Appointment;
  admin: boolean;
  embedded: boolean;
  editing: boolean;
  onAction: (action: "cancel" | "reschedule") => void;
  onEdit: () => void;
}): ReactJSX.Element {
  const row = data.snapshot;
  const Heading = embedded ? "h3" : "h1";
  return (
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
      <div className="grid gap-2">
        <span className="text-caption text-muted-foreground">
          {formatDateOnlyBR(row.date)} · {row.startTime}–{row.endTime}
        </span>
        <Heading className="font-display text-h2 font-semibold text-heading">
          {embedded ? purposes[row.purpose] : row.student.name}
        </Heading>
        <p className="text-sm text-muted-foreground">
          {purposes[row.purpose]} · {row.teacher?.name ?? copyPt.teacherTbd}
        </p>
      </div>
      <AppointmentDetailActions
        data={data}
        admin={admin}
        editing={editing}
        onAction={onAction}
        onEdit={onEdit}
      />
    </header>
  );
}

function AppointmentDetailActions({
  data,
  admin,
  editing,
  onAction,
  onEdit,
}: {
  data: Appointment;
  admin: boolean;
  editing: boolean;
  onAction: (action: "cancel" | "reschedule") => void;
  onEdit: () => void;
}): ReactJSX.Element {
  const row = data.snapshot;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <AppointmentBadge status={row.status} rescheduled={Boolean(data.rescheduledToId)} />
      {row.status === "SCHEDULED" && admin && (
        <>
          <Button variant="secondary" onClick={() => onAction("reschedule")}>
            <CalendarClock aria-hidden="true" />
            {copyPt.reschedule2}
          </Button>
          <Button variant="ghost" onClick={() => onAction("cancel")}>
            <X aria-hidden="true" />
            {copyPt.cancelAppointment}
          </Button>
        </>
      )}
      {!data.restriction && row.status !== "SCHEDULED" && !editing && (
        <Button variant="secondary" onClick={onEdit}>
          <Pencil aria-hidden="true" />
          {copyPt.correctRecord}
        </Button>
      )}
    </div>
  );
}

function AppointmentDetailAside({
  data,
  admin,
  embedded,
}: {
  data: Appointment;
  admin: boolean;
  embedded: boolean;
}): ReactJSX.Element {
  const row = data.snapshot;
  return (
    <aside className="grid gap-5 rounded-md border border-border bg-card p-5">
      <div className="grid gap-1">
        <h2 className="text-caption font-semibold text-muted-foreground">{copyPt.meeting}</h2>
        {row.targetClassSessionId ? (
          <ClassRecordTrigger sessionId={row.targetClassSessionId}>
            {row.targetClassName} {copyPt.bulletOpenLesson}
          </ClassRecordTrigger>
        ) : (
          <p className="text-sm">{copyPt.individualAppointment}</p>
        )}
        <p className="text-caption text-muted-foreground">
          {row.format === "IN_PERSON" ? copyPt.inPerson : copyPt.online}
        </p>
      </div>
      {row.plannedContent && (
        <div className="grid gap-2 border-t border-border pt-4">
          <h2 className="text-sm font-semibold">{copyPt.forecastForTheMeeting}</h2>
          <p className="whitespace-pre-wrap text-sm text-muted-foreground">{row.plannedContent}</p>
        </div>
      )}
      <AppointmentAttribution data={data} />
      <AppointmentDetailLinks data={data} admin={admin} embedded={embedded} />
    </aside>
  );
}

function AppointmentAttribution({ data }: { data: Appointment }): ReactJSX.Element {
  const row = data.snapshot;
  return (
    <div className="grid gap-2 border-t border-border pt-4 text-caption text-muted-foreground">
      <p>
        {copyPt.scheduledBy} {row.scheduledBy?.name ?? MISSING_AUTHOR}
        <br />
        {stamp(row.scheduledAt)}
      </p>
      {row.recordedAt && (
        <p>
          {copyPt.registeredBy2} {row.recordedBy?.name ?? MISSING_AUTHOR}
          <br />
          {stamp(row.recordedAt)}
        </p>
      )}
      {row.cancelledAt && (
        <p>
          {data.rescheduledToId ? copyPt.rescheduled : copyPt.cancelled} {copyPt.by}{" "}
          {row.cancelledBy?.name ?? MISSING_AUTHOR}
          <br />
          {stamp(row.cancelledAt)}
        </p>
      )}
    </div>
  );
}

function AppointmentDetailLinks({
  data,
  admin,
  embedded,
}: {
  data: Appointment;
  admin: boolean;
  embedded: boolean;
}): ReactJSX.Element {
  const row = data.snapshot;
  return (
    <>
      {admin && !embedded && (
        <Link
          href={`/alunos/${row.student.id}`}
          className="text-sm font-medium text-interactive hover:underline"
        >
          {copyPt.viewStudentProfile}
        </Link>
      )}
      {row.rescheduledFromId && (
        <Link
          href={`/atendimentos/${row.rescheduledFromId}`}
          className="text-caption text-interactive hover:underline"
        >
          {copyPt.viewPreviousSchedule}
        </Link>
      )}
      {data.rescheduledToId && (
        <Link
          href={`/atendimentos/${data.rescheduledToId}`}
          className="text-caption text-interactive hover:underline"
        >
          {copyPt.openNewSchedule}
        </Link>
      )}
    </>
  );
}

function AppointmentRecordSection({
  data,
  editable,
  view,
  setView,
  onFinishEditing,
}: {
  data: Appointment;
  editable: boolean;
  view: string;
  setView: (view: string) => void;
  onFinishEditing: () => void;
}): ReactJSX.Element {
  let content: ReactJSX.Element;
  if (editable) content = <AppointmentRecordForm data={data} onClose={onFinishEditing} />;
  else if (view === "history") content = <AppointmentHistory data={data} />;
  else
    content = (
      <AppointmentAccount row={data.snapshot} rescheduled={Boolean(data.rescheduledToId)} />
    );
  return (
    <section className="grid min-w-0 gap-5 lg:col-span-2">
      {!editable && (
        <Tabs variant="underline" value={view} onValueChange={setView}>
          <TabsList aria-label={copyPt.registrationOfTheAppointment}>
            <TabsTab value="record">{copyPt.currentLog}</TabsTab>
            <TabsTab value="history">
              {copyPt.historyOfChanges} {data.history.length}
            </TabsTab>
          </TabsList>
        </Tabs>
      )}
      {content}
    </section>
  );
}

function AppointmentHistory({ data }: { data: Appointment }): ReactJSX.Element {
  return (
    <div className="grid gap-3">
      {data.history.map((revision) => (
        <details key={revision.id} className="rounded-md border border-border bg-card p-4">
          <summary className="cursor-pointer text-sm">
            <span className="font-medium">
              {revision.author?.name ?? copyPt.unregisteredAuthor}
            </span>
            <span className="mt-1 block text-caption text-muted-foreground">
              {stamp(revision.at)} · {HISTORY_KIND_LABELS[revision.kind] ?? copyPt.record}
            </span>
          </summary>
          <div className="mt-4 grid gap-4">
            {revision.reason && (
              <p className="text-caption text-muted-foreground">{revision.reason}</p>
            )}
            <AppointmentAccount row={revision.snapshot} />
          </div>
        </details>
      ))}
      {data.history.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {copyPt.theNextRecordWillPreserveInformationLeftHistory}
        </p>
      )}
    </div>
  );
}
export function CancelAppointmentDialog({
  row,
  onClose,
  embedded = false,
  onPendingChange,
}: {
  row: AppointmentSnapshot;
  onClose: () => void;
  embedded?: boolean;
  onPendingChange?: ((pending: boolean) => void) | undefined;
}): ReactJSX.Element {
  const [reason, setReason] = useState("");
  const validation = useValidation();
  const refresh = useAppointmentRefresh();
  const mutation = trpc.appointments.cancel.useMutation({
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  useEffect(() => {
    onPendingChange?.(mutation.isPending);
    return () => onPendingChange?.(false);
  }, [mutation.isPending, onPendingChange]);
  return (
    <TaskDialog
      embedded={embedded}
      returnAction={embedded ? { label: copyPt.backToAppointment, onClick: onClose } : undefined}
      title={copyPt.cancelAppointment}
      description={formatMessage(
        copyPt.formatAt,
        row.student.name,
        formatDateOnlyBR(row.date),
        row.startTime,
      )}
      firstField="cancel-reason"
      formId="appointment-cancel"
      submitLabel="Confirmar cancelamento"
      submitVariant="destructive"
      pending={mutation.isPending}
      onClose={onClose}
      error={mutation.error?.message}
      bodyRef={validation.body}
    >
      <CancelAppointmentForm
        row={row}
        reason={reason}
        validation={validation}
        pending={mutation.isPending}
        onSubmit={(parsed) => mutation.mutate(parsed)}
        onReasonChange={setReason}
      />
    </TaskDialog>
  );
}

function CancelAppointmentForm({
  row,
  reason,
  validation,
  pending,
  onSubmit,
  onReasonChange,
}: {
  row: AppointmentSnapshot;
  reason: string;
  validation: ReturnType<typeof useValidation>;
  pending: boolean;
  onSubmit: (input: ReturnType<typeof appointmentCancelSchema.parse>) => void;
  onReasonChange: (reason: string) => void;
}): ReactJSX.Element {
  return (
    <form
      id="appointment-cancel"
      noValidate
      className="grid gap-4 pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = validation.validate(appointmentCancelSchema, {
          id: row.id,
          expectedVersion: row.version,
          reason,
        });
        if (parsed && !pending) onSubmit(parsed);
      }}
    >
      <p className="text-sm text-muted-foreground">
        {copyPt.theHistoryWillBePreservedMinutesAnotherMakeupLesson}
      </p>
      <CancelReasonField
        reason={reason}
        onChange={(value) => {
          onReasonChange(value);
          validation.clear("reason");
        }}
        error={validation.errors.reason}
      />
    </form>
  );
}

function CancelReasonField({
  reason,
  onChange,
  error,
}: {
  reason: string;
  onChange: (reason: string) => void;
  error: string | undefined;
}): ReactJSX.Element {
  return (
    <NarrativeField
      name="cancel-reason"
      label={copyPt.reason}
      placeholder={copyPt.whyTheAppointmentWasCancelled}
      value={reason}
      onChange={onChange}
      error={error}
    />
  );
}
