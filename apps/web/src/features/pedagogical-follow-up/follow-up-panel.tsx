"use client";
import { useEffect, useId, useRef, useState, type ReactElement, type RefObject } from "react";
import { parseAsString, useQueryState } from "nuqs";
import { saoPauloDateOnly } from "@lazuli/domain";
import { Button, InlineSkeleton, useArrival } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { isAdministrativeRole } from "~/lib/access";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import copyPt from "../../i18n/pt";
import { FollowUpButtons, FollowUpHeader } from "./follow-up-header";
import { FollowUpList, RecordDetail } from "./follow-up-list";
import { followUpSummary, isSelected, type FollowUpRecord } from "./follow-up-records";
import { OccurrenceForm } from "./occurrence-form";
import { StudentInterventionForm } from "./student-intervention-form";
import {
  parseFollowUpSelection,
  type FollowUpSelection,
  type SelectFollowUp,
} from "./student-navigation";
import { useFollowUpRecords } from "./use-follow-up-records";
import styles from "./follow-up-panel.module.css";

const ANCHOR = "acompanhamento";
type Action = "occurrence" | "intervention" | null;
type Student = { id: string; name: string };
type RecordsQuery = ReturnType<typeof useFollowUpRecords>;
type PanelProps = {
  student: Student;
  /** Only a student with a current enrollment receives new records; the past stays readable. */
  canRecord: boolean;
  opening: ReturnType<typeof useFollowUpOpening>;
};

/** Whether the follow-up is open; a link to the section or to one record opens it. */
export function useFollowUpOpening(): {
  open: boolean;
  setOpen: (open: boolean) => void;
  selection: FollowUpSelection | null;
  select: SelectFollowUp;
  clear: () => void;
} {
  const [record, setRecord] = useQueryState("registro", parseAsString.withDefault(""));
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (globalThis.location.hash === `#${ANCHOR}`) setOpened(true);
  }, []);
  const selection = parseFollowUpSelection(record);
  return {
    open: opened || Boolean(selection),
    setOpen: (open) => {
      setOpened(open);
      if (!open && selection) void setRecord(null);
    },
    selection,
    select: (next) => {
      setOpened(true);
      void setRecord(`${next.kind}:${next.id}`);
    },
    clear: () => {
      setOpened(true);
      if (record) void setRecord(null);
    },
  };
}

export function FollowUpPanel(props: PanelProps): ReactElement | null {
  const { student, canRecord, opening } = props;
  const query = useFollowUpRecords(student.id);
  const { records } = query;
  const [action, setAction] = useState<Action>(null);
  const anchor = useAnchor(Boolean(records));
  const panelId = useId();
  if (!canRecord && records?.length === 0) return null;
  const title = canRecord ? copyPt.educationalFollowUp : copyPt.academicHistory;
  const expandable = isExpandable(records, opening.selection);
  const open = expandable && opening.open;
  return (
    <section
      id={ANCHOR}
      ref={anchor}
      className={styles.follow}
      aria-label={title}
      aria-busy={!records && !query.failed}
    >
      <FollowUpHeader
        id={panelId}
        title={title}
        summary={<PanelSummary {...query} />}
        expandable={expandable}
        open={open}
        onToggle={() => opening.setOpen(!open)}
      >
        <PanelButtons {...query} canRecord={canRecord} open={setAction} />
      </FollowUpHeader>
      {expandable && records && (
        <div id={panelId} className={motion.expand} data-open={open} inert={!open}>
          <div>
            <Records {...{ records, opening }} studentId={student.id} readOnly={!canRecord} />
          </div>
        </div>
      )}
      {canRecord && <RecordForm {...{ student, action, opening }} close={() => setAction(null)} />}
    </section>
  );
}

function isExpandable(
  records: FollowUpRecord[] | undefined,
  selection: FollowUpSelection | null,
): boolean {
  return Boolean(records && (records.length > 0 || selection));
}

/** The list arrives after the browser looked for the anchor, so the jump waits for it. */
function useAnchor(settled: boolean): RefObject<HTMLElement | null> {
  const anchor = useRef<HTMLElement>(null);
  useEffect(() => {
    if (settled && globalThis.location.hash === `#${ANCHOR}`)
      anchor.current?.scrollIntoView({ block: "start" });
  }, [settled]);
  return anchor;
}

function PanelSummary({ records, failed }: RecordsQuery): ReactElement {
  if (records) return <Summary records={records} />;
  if (failed) return <span>{copyPt.couldNotLoadTheRecords}</span>;
  return <InlineSkeleton className="w-96 max-w-full" />;
}

function PanelButtons({
  records,
  failed,
  retry,
  canRecord,
  open,
}: RecordsQuery & { canRecord: boolean; open: (action: Action) => void }): ReactElement {
  const admin = useAdministrative();
  return (
    <>
      {failed && (
        <Button size="sm" variant="ghost" onClick={retry}>
          {copyPt.tryAgain2}
        </Button>
      )}
      {canRecord && (
        <FollowUpButtons
          admin={admin}
          // With the list unavailable the server still decides.
          hasOccurrence={failed || Boolean(records?.some((row) => row.kind === "occurrence"))}
          {...(records || failed ? { open } : {})}
        />
      )}
    </>
  );
}

function useAdministrative(): boolean {
  const me = trpc.me.useQuery();
  // The shell already knows the role: without it the second action would push in after the query.
  const access = useStaffAccess();
  return me.data ? isAdministrativeRole(me.data.role) : access.administrative;
}

function Summary({ records }: { records: FollowUpRecord[] }): ReactElement {
  const arrival = useArrival(true);
  const text = followUpSummary(records, saoPauloDateOnly(new Date()));
  return (
    <span className={arrival} title={text}>
      {text}
    </span>
  );
}

function Records({
  records,
  opening: { selection, select, clear },
  studentId,
  readOnly,
}: {
  records: FollowUpRecord[];
  opening: ReturnType<typeof useFollowUpOpening>;
  studentId: string;
  readOnly: boolean;
}): ReactElement {
  // A link to a removed record, or to someone else's, answers with the reason above the list.
  const missing = selection && !records.some((record) => isSelected(record, selection));
  return (
    <>
      {missing && (
        <div className={styles.followBody}>
          <RecordDetail {...{ selection, studentId, select, readOnly }} />
        </div>
      )}
      {records.length > 0 && (
        <FollowUpList {...{ records, studentId, selection, select, clear, readOnly }} />
      )}
    </>
  );
}

function RecordForm({
  student,
  action,
  opening: { selection, select },
  close,
}: {
  student: Student;
  action: Action;
  opening: ReturnType<typeof useFollowUpOpening>;
  close: () => void;
}): ReactElement | null {
  if (action === "occurrence")
    return (
      <OccurrenceForm
        student={student}
        onClose={close}
        onCreated={(id) => select({ kind: "occurrence", id })}
      />
    );
  if (action === "intervention")
    return (
      <StudentInterventionForm
        student={student}
        initialOccurrenceIds={selection?.kind === "occurrence" ? [selection.id] : []}
        onClose={close}
        onCreated={(id) => select({ kind: "intervention", id })}
      />
    );
  return null;
}
