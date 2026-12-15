"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Link2, Pencil } from "lucide-react";
import { Badge, Button } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { CATEGORY, dateLabel, recordedLabel, QueryState, type Occurrence } from "./shared";
import { useOccurrenceClass } from "./occurrence-class";
import { OccurrenceStatus } from "./occurrence-status";
import { OccurrenceEditForm } from "./action-forms";
import { LinkOccurrenceForm } from "./link-form";
import type { SelectFollowUp } from "./student-navigation";
import { DeskDetailLoading } from "./student-desk-loading";
import styles from "./student-desk.module.css";
type OccurrenceAction = "edit" | "link" | null;
type Props = { id: string; studentId: string; select: SelectFollowUp; readOnly?: boolean };
export function DeskOccurrence({ id, studentId, select, readOnly = false }: Props): ReactElement {
  const query = trpc.occurrences.byId.useQuery({ id }, { retry: false });
  if (query.isPending) return <DeskDetailLoading />;
  return (
    <>
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {query.data &&
        (query.data.studentId === studentId ? (
          <OccurrenceRecord key={id} row={query.data} select={select} readOnly={readOnly} />
        ) : (
          <p role="alert">{copyPt.thisIncidentBelongsToAnotherStudent}</p>
        ))}
    </>
  );
}
function OccurrenceRecord({
  row,
  select,
  readOnly,
}: {
  row: Occurrence;
  select: SelectFollowUp;
  readOnly: boolean;
}): ReactElement {
  const [action, setAction] = useState<OccurrenceAction>(null);
  return (
    <article className={styles.record}>
      <OccurrenceHeading row={row} readOnly={readOnly} onLink={() => setAction("link")} />
      <div
        className={styles.recordBody}
        tabIndex={0}
        role="region"
        aria-label={copyPt.registrationContent}
      >
        <OccurrenceStatus row={row} />
        <OccurrenceBody
          row={row}
          select={select}
          onEdit={readOnly || !row.canEdit ? undefined : () => setAction("edit")}
        />
      </div>
      {action === "edit" && !readOnly && row.canEdit && (
        <OccurrenceEditForm row={row} onClose={() => setAction(null)} />
      )}
      {action === "link" && (
        <LinkOccurrenceForm
          studentId={row.studentId}
          target={{ type: "occurrence", id: row.id }}
          exclude={[row.id, ...row.related.map((item) => item.id)]}
          onClose={() => setAction(null)}
        />
      )}
    </article>
  );
}
function OccurrenceHeading({
  row,
  readOnly,
  onLink,
}: {
  row: Occurrence;
  readOnly: boolean;
  onLink: () => void;
}): ReactElement {
  const lessonClass = useOccurrenceClass()(row.classSession);
  return (
    <header className={styles.recordHeading}>
      <h3>{row.title}</h3>
      <div className={styles.recordToolbar}>
        <div className={styles.recordMeta}>
          <p>
            {row.classSession ? copyPt.lessonOf + " " : copyPt.eventIn + " "}
            {dateLabel(row.classSession?.date ?? row.occurredOn ?? row.createdAt)}{" "}
            {row.occurredTime}
            {lessonClass && ` · ${lessonClass}`}
          </p>
          <span aria-hidden="true">·</span>
          <span className={styles.recordType}>{copyPt.incident}</span>
          <Badge variant="neutral">{CATEGORY[row.category]}</Badge>
        </div>
        {!readOnly && (
          <Button size="compact-responsive" variant="secondary" onClick={onLink}>
            <Link2 aria-hidden="true" />
            {copyPt.linkIncident2}
          </Button>
        )}
      </div>
    </header>
  );
}
function OccurrenceBody({
  row,
  select,
  onEdit,
}: {
  row: Occurrence;
  select: SelectFollowUp;
  onEdit?: (() => void) | undefined;
}): ReactElement {
  return (
    <>
      <section className={styles.occurrenceSection}>
        <div className={styles.sectionHeading}>
          <h4>{copyPt.whatHappened}</h4>
          {onEdit && (
            <Button
              size="icon-compact-responsive"
              variant="ghost"
              aria-label={copyPt.editReport}
              title={copyPt.editReport}
              onClick={onEdit}
            >
              <Pencil aria-hidden="true" />
            </Button>
          )}
        </div>
        <p>{row.account}</p>
        <small>
          {copyPt.registeredBy2} {row.recordedBy.name} · {recordedLabel(row.createdAt)}
        </small>
      </section>
      {row.initialResponse && (
        <section className={styles.occurrenceSection}>
          <h4>{copyPt.immediateAction}</h4>
          <p>{row.initialResponse}</p>
        </section>
      )}
      <OccurrenceRelations row={row} select={select} />
    </>
  );
}

function OccurrenceRelations({
  row,
  select,
}: {
  row: Occurrence;
  select: SelectFollowUp;
}): ReactElement {
  return (
    <>
      <section className={styles.occurrenceSection}>
        <h4>
          {copyPt.relatedInterventionsSeparator} {row.interventions.length}
        </h4>
        {row.interventions.map((item) => (
          <button
            key={item.id}
            className={styles.related}
            onClick={() => select({ kind: "intervention", id: item.id })}
          >
            <strong>{item.title}</strong>
            <small>{item.responsible.name}</small>
          </button>
        ))}
        {row.interventions.length === 0 && (
          <p className={styles.muted}>{copyPt.noRelatedInterventions}</p>
        )}
      </section>
      {row.related.length > 0 && (
        <section>
          <h4>{copyPt.relatedIncidents2}</h4>
          {row.related.map((item) => (
            <button
              key={item.id}
              className={styles.related}
              onClick={() => select({ kind: "occurrence", id: item.id })}
            >
              <small>
                {dateLabel(item.classSession?.date ?? item.occurredOn ?? item.createdAt)}
              </small>
              <strong>{item.title}</strong>
            </button>
          ))}
        </section>
      )}
    </>
  );
}
