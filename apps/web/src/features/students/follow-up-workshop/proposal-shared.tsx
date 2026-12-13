import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { ArrowRight, BookOpen, ChevronDown, Plus } from "lucide-react";
import { Badge, Button } from "@lazuli/ui";
import type { WorkshopView } from "./controller";
import type { Case } from "./model";
import { CaseDetail, OccurrenceDetail, Status } from "./record-views";
import styles from "./profile-proposals.module.css";
export function Identity({ compact = false }: { compact?: boolean }): ReactElement {
  return (
    <header className={styles.identity} data-compact={compact}>
      <p className={styles.breadcrumb}>
        {copyPt.students} <span>/</span> {copyPt.academicProfile}
      </p>
      <div className={styles.name}>
        <h1>{copyPt.marinaOliveira}</h1>
        <Badge variant="success">{copyPt.activeFeminine}</Badge>
      </div>
      <p>{copyPt.teensConnectConnect1}</p>
    </header>
  );
}

export function StudentContext(): ReactElement {
  return (
    <aside className={styles.context} aria-label={copyPt.contextOfTheStudent}>
      <SchoolContext />
      <section>
        <h2>{copyPt.learning}</h2>
        <dl>
          <div>
            <dt>{copyPt.attendance}</dt>
            <dd>
              93% <small>{copyPt.value26Of28Lessons}</small>
            </dd>
          </div>
          <div>
            <dt>{copyPt.overallAverage}</dt>
            <dd>
              76,75 <small>{copyPt.currentStage2}</small>
            </dd>
          </div>
        </dl>
      </section>
      <section>
        <h2>{copyPt.family}</h2>
        <p>{copyPt.carolinaOliveira}</p>
        <p className={styles.muted}>{copyPt.responsibleForTheStudent}</p>
      </section>
      <details>
        <summary>
          {copyPt.lastAppointment} <ChevronDown aria-hidden="true" />
        </summary>
        <p>{copyPt.familyTalkOctober8}</p>
        <p className={styles.muted}>
          {copyPt.combinedShortRoutineWritingHomeFictitiousExampleWorkshop}
        </p>
      </details>
    </aside>
  );
}

export function NewRecord({
  vm,
  primary = false,
}: {
  vm: WorkshopView;
  primary?: boolean;
}): ReactElement {
  return (
    <div className={styles.inlineActions}>
      <Button
        size="sm"
        variant={primary ? "primary" : "secondary"}
        onClick={() => vm.open("occurrence")}
      >
        <Plus aria-hidden="true" />
        {copyPt.logIncident}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => vm.open("create")}>
        {copyPt.openIntervention}
      </Button>
    </div>
  );
}

export function EmptyState({ vm }: { vm: WorkshopView }): ReactElement {
  return (
    <section className={styles.empty}>
      <BookOpen aria-hidden="true" />
      <h2>{copyPt.theStoryBeginsInTheNextRecord}</h2>
      <p>{copyPt.registerStatusLessonOrOpenInterventionCombineActionStudent}</p>
      <NewRecord vm={vm} primary />
    </section>
  );
}

export function Detail({
  vm,
  fallback,
}: {
  vm: WorkshopView;
  fallback?: Case | undefined;
}): ReactElement {
  const row = vm.selectedCase ?? (vm.selectedOccurrence ? undefined : fallback);
  if (row)
    return (
      <CaseDetail
        row={row}
        state={vm.state}
        open={vm.open}
        select={vm.setSelection}
        focus={false}
      />
    );
  if (vm.selectedOccurrence)
    return (
      <OccurrenceDetail
        row={vm.selectedOccurrence}
        state={vm.state}
        open={vm.open}
        select={vm.setSelection}
      />
    );
  return <p className={styles.empty}>{copyPt.selectRecordCheckContextContinueAction}</p>;
}

export function CaseLink({ row, vm }: { row: Case; vm: WorkshopView }): ReactElement {
  return (
    <button
      type="button"
      className={styles.caseLink}
      aria-pressed={vm.selectedCase?.id === row.id}
      onClick={() => vm.setSelection({ type: "case", id: row.id })}
    >
      <span>
        <Status row={row} />
        <strong>{row.title}</strong>
        <small>{row.teacher}</small>
      </span>
      <ArrowRight aria-hidden="true" />
    </button>
  );
}

function SchoolContext(): ReactElement {
  return (
    <section>
      <h2>{copyPt.atSchool}</h2>
      <dl>
        <div>
          <dt>{copyPt.class}</dt>
          <dd>{copyPt.connect1}</dd>
        </div>
        <div>
          <dt>{copyPt.teacher}</dt>
          <dd>{copyPt.beatrizAlbuquerque}</dd>
        </div>
        <div>
          <dt>{copyPt.meetings}</dt>
          <dd>{copyPt.segAndQua14H15H30}</dd>
        </div>
      </dl>
    </section>
  );
}
