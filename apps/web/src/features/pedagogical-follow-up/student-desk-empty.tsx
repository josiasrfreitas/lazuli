import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { BookOpenText, Plus, Search } from "lucide-react";
import { Button } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { KEEP_FAILURE, QueryState } from "./shared";
import { DeskDetailLoading } from "./student-desk-loading";
import { DeskOccurrence } from "./desk-occurrence";
import { DeskIntervention } from "./desk-intervention";
import type { SelectFollowUp } from "./student-navigation";
import styles from "./student-desk.module.css";

export function DeskEmptyDetail({
  studentId,
  create,
  select,
  readOnly = false,
}: {
  studentId: string;
  create: () => void;
  select: SelectFollowUp;
  readOnly?: boolean;
}): ReactElement {
  const input = { studentId, search: "", page: 1 };
  const occurrences = trpc.occurrences.list.useQuery(input, KEEP_FAILURE);
  const interventions = trpc.interventions.list.useQuery(input, KEEP_FAILURE);
  if (occurrences.isPending || interventions.isPending) return <DeskDetailLoading />;
  if (!occurrences.data || !interventions.data)
    return (
      <div className={styles.failure}>
        <QueryState
          pending={false}
          error={occurrences.error ?? interventions.error}
          retry={() => {
            void occurrences.refetch();
            void interventions.refetch();
          }}
        />
      </div>
    );
  return (
    <DeskFirstRecord
      occurrenceId={occurrences.data.rows[0]?.id}
      interventionId={interventions.data.rows[0]?.id}
      studentId={studentId}
      select={select}
      readOnly={readOnly}
      create={create}
    />
  );
}

function DeskFirstRecord({
  occurrenceId,
  interventionId,
  studentId,
  select,
  readOnly,
  create,
}: {
  occurrenceId?: string | undefined;
  interventionId?: string | undefined;
  studentId: string;
  select: SelectFollowUp;
  readOnly: boolean;
  create: () => void;
}): ReactElement {
  if (occurrenceId)
    return (
      <DeskOccurrence id={occurrenceId} studentId={studentId} select={select} readOnly={readOnly} />
    );
  if (interventionId)
    return (
      <DeskIntervention
        id={interventionId}
        studentId={studentId}
        select={select}
        readOnly={readOnly}
      />
    );
  if (readOnly)
    return <p className="p-5 text-sm text-muted-foreground">{copyPt.noPreviousAcademicRecords}</p>;
  return <DeskEmptyContent create={create} />;
}

function DeskEmptyContent({ create }: { create: () => void }): ReactElement {
  return (
    <div className={styles.emptyDetail}>
      <BookOpenText aria-hidden="true" />
      <h3>{copyPt.everyStoryBeginsWithAFirstRecord}</h3>
      <p>{copyPt.spaceWillGatherObservationsTreatativesEvolutionsShareStartIncident}</p>
      <Button size="sm" onClick={create}>
        <Plus aria-hidden="true" />
        {copyPt.recordFirstIncident}
      </Button>
    </div>
  );
}

export function DeskEmptyList({
  filtered,
  kind,
}: {
  filtered: boolean;
  kind: "occurrence" | "intervention";
}): ReactElement {
  const copy =
    kind === "occurrence"
      ? {
          title: copyPt.theFirstPagesAreComing,
          body: copyPt.observationsLessonsWillAppearHereOneStoryTime,
        }
      : {
          title: copyPt.noInterventionHere,
          body: copyPt.theTreatmentPerformedWithTheStudentWillAppearHere,
        };
  const Icon = filtered ? Search : BookOpenText;
  return (
    <div className={styles.emptyList} role="status">
      <Icon aria-hidden="true" />
      <strong>{filtered ? copyPt.noRecordFound : copy.title}</strong>
      <p>{filtered ? copyPt.tryAnotherTerm : copy.body}</p>
    </div>
  );
}
