"use client";
import copyPt from "../../../i18n/pt";
import { type ReactElement } from "react";
import { ArrowLeft, BookOpen, CalendarClock, ChevronDown, MessageSquareText } from "lucide-react";
import { Button } from "@lazuli/ui";

import {
  CaseChoice,
  CaseDetail,
  EmptyResults,
  OccurrenceChoice,
  OccurrenceDetail,
} from "./record-views";
import { type WorkshopView } from "./controller";
import { isOverdue } from "./model";
import styles from "./workshop.module.css";

export function TimelineView({ vm }: { vm: WorkshopView }): ReactElement {
  const { setSelection, selectedCase, selectedOccurrence, cases, occurrences } = vm;
  const detail = <SelectedRecord vm={vm} />;
  return (
    <div className={styles.timelineLayout}>
      <div className={styles.stream}>
        <h3>{copyPt.interventionsAndTheirDevelopments}</h3>
        {cases.map((row) => (
          <article className={styles.timelineItem} key={row.id}>
            <div className={styles.timelineMarker}>
              <MessageSquareText aria-hidden="true" />
            </div>
            <div className={styles.timelineBody}>
              <CaseChoice
                row={row}
                selected={selectedCase?.id === row.id}
                onSelect={() =>
                  setSelection(selectedCase?.id === row.id ? null : { type: "case", id: row.id })
                }
              />
              {selectedCase?.id === row.id && detail}
            </div>
          </article>
        ))}
        {cases.length === 0 && <EmptyResults />}
        <h3>{copyPt.lessonReports}</h3>
        {occurrences.map((row) => (
          <article className={styles.timelineItem} key={row.id}>
            <div className={styles.timelineMarker}>
              <BookOpen aria-hidden="true" />
            </div>
            <div className={styles.timelineBody}>
              <OccurrenceChoice
                row={row}
                onSelect={() => setSelection({ type: "occurrence", id: row.id })}
              />
              {selectedOccurrence?.id === row.id && detail}
            </div>
          </article>
        ))}
      </div>
      <TimelineContext />
    </div>
  );
}
export function DossierView({ vm }: { vm: WorkshopView }): ReactElement {
  const { selection, setSelection, selectedCase, cases, occurrences } = vm;
  const detail = <SelectedRecord vm={vm} />;
  return (
    <div className={styles.dossier} data-detail={selection !== null}>
      <aside className={styles.recordRail}>
        <h3>{copyPt.interventions}</h3>
        {cases.map((row) => (
          <CaseChoice
            key={row.id}
            row={row}
            selected={selectedCase?.id === row.id}
            onSelect={() => setSelection({ type: "case", id: row.id })}
          />
        ))}
        {cases.length === 0 && <EmptyResults />}
        <h3>{copyPt.incidents}</h3>
        {occurrences.map((row) => (
          <OccurrenceChoice
            key={row.id}
            row={row}
            onSelect={() => setSelection({ type: "occurrence", id: row.id })}
          />
        ))}
      </aside>
      <div className={styles.detailPane}>
        <div className={styles.mobileBack}>
          <Button variant="ghost" size="sm" onClick={() => setSelection(null)}>
            <ArrowLeft aria-hidden="true" />
            {copyPt.backToRecords}
          </Button>
        </div>
        {detail}
      </div>
    </div>
  );
}
export function FocusView({ vm }: { vm: WorkshopView }): ReactElement {
  const { setSelection, filter, selectedCase, cases, occurrences } = vm;
  const detail = <SelectedRecord vm={vm} />;
  return (
    <div className={styles.focusLayout}>
      <div className={styles.focusQueue}>
        <h3>{filter === "closed" ? copyPt.revisitResults : copyPt.whatNeedsAttention}</h3>
        <p>{copyPt.chooseAnInterventionToContinue}</p>
        <div className={styles.focusChoices}>
          {cases
            .toSorted((left, right) => Number(isOverdue(right)) - Number(isOverdue(left)))
            .map((row) => (
              <CaseChoice
                key={row.id}
                row={row}
                selected={selectedCase?.id === row.id}
                onSelect={() => setSelection({ type: "case", id: row.id })}
              />
            ))}
        </div>
        {cases.length === 0 && <EmptyResults />}
      </div>
      <div className={styles.focusDetail}>{detail}</div>
      <details className={styles.occurrenceShelf}>
        <summary>
          {copyPt.lessonReportsWithSeparator} {occurrences.length}
          <ChevronDown aria-hidden="true" />
        </summary>
        {occurrences.map((row) => (
          <OccurrenceChoice
            key={row.id}
            row={row}
            onSelect={() => setSelection({ type: "occurrence", id: row.id })}
          />
        ))}
      </details>
    </div>
  );
}
export function SelectedRecord({ vm }: { vm: WorkshopView }): ReactElement {
  const { selectedCase, selectedOccurrence, state, open, setSelection, direction } = vm;
  if (selectedCase)
    return (
      <CaseDetail
        row={selectedCase}
        state={state}
        open={open}
        select={setSelection}
        focus={direction === "focus"}
      />
    );
  if (selectedOccurrence)
    return (
      <OccurrenceDetail row={selectedOccurrence} state={state} open={open} select={setSelection} />
    );
  return (
    <div className={styles.empty}>
      <MessageSquareText aria-hidden="true" />
      <h3>{copyPt.chooseALog}</h3>
      <p>{copyPt.theReportActionsAppearHereWithinProfile}</p>
    </div>
  );
}

function TimelineContext(): ReactElement {
  return (
    <aside className={styles.contextAside}>
      <h3>{copyPt.continuityOfCare}</h3>
      <p>{copyPt.theReportPreservesWhatHappenedInterventionActionsAccompanyStudent}</p>
      <h4>{copyPt.nextRevision}</h4>
      <p>{copyPt.checkOutResultLastCombinedBeforeSettingNewStep}</p>
      <div className={styles.reviewDate}>
        <CalendarClock aria-hidden="true" />
        <span>
          {copyPt.todayOnTheSet}
          <br />
          <strong>{copyPt.value13October2026}</strong>
        </span>
      </div>
    </aside>
  );
}
