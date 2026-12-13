"use client";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  RotateCcw,
} from "lucide-react";
import { Button, Input, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { useWorkshop, type WorkshopView } from "./controller";
import { initialWorkshopState, isOverdue, type Case } from "./model";
import { ActionDialog } from "./workshop-chrome";
import { CaseDetail, Status } from "./record-views";
import styles from "./profile-proposals.module.css";
import {
  Identity,
  StudentContext,
  NewRecord,
  EmptyState,
  Detail,
  CaseLink,
} from "./proposal-shared";

type Mode = "journal" | "desk" | "review";
const PROPOSALS = {
  journal: {
    name: "Prontuário vivo",
    benefit: copyPt.readStudentsRouteOpenActReportItself,
    cost: copyPt.priorizesContextALongHistoryRequiresMoreScrolling,
  },
  desk: {
    name: "Mesa de acompanhamento",
    benefit: copyPt.switchBetweenRecordsListDetailSight,
    cost: copyPt.priorizesOperationDevotesMoreSpaceProfileMonitoring,
  },
  review: {
    name: "Revisão por próximo passo",
    benefit: copyPt.startMostUrgentArrangementReviewOneCaseTime,
    cost: copyPt.prioritisesContinuityTheCompleteViewRemainsInHistory,
  },
};

export function ProfileProposal({
  mode,
  embedded = false,
}: {
  mode: Mode;
  embedded?: boolean;
}): ReactElement {
  const vm = useWorkshop();
  const proposal = PROPOSALS[mode];
  const [empty, setEmpty] = useState(false);
  function reset(blank: boolean): void {
    vm.setState(blank ? { cases: [], occurrences: [] } : initialWorkshopState());
    vm.setSelection(null);
    vm.setAction(null);
    vm.setSearch("");
    vm.setFilter("active");
    vm.setNotice("");
    setEmpty(blank);
  }
  return (
    <div className={`${styles.proposal} ${embedded ? styles.embedded : ""}`} data-proposal={mode}>
      <ProposalNote proposal={proposal} empty={empty} reset={reset} />
      {embedded ? (
        <EmbeddedRecords mode={mode} vm={vm} />
      ) : (
        <>
          {mode === "journal" && <JournalProfile vm={vm} />}
          {mode === "desk" && <DeskProfile vm={vm} />}
          {mode === "review" && <ReviewProfile vm={vm} />}
        </>
      )}
      <p role="status" className={styles.notice}>
        {vm.notice}
      </p>
      <ActionDialog vm={vm} />
    </div>
  );
}

function ProposalNote({
  proposal,
  empty,
  reset,
}: {
  proposal: (typeof PROPOSALS)[Mode];
  empty: boolean;
  reset: (blank: boolean) => void;
}): ReactElement {
  return (
    <aside className={styles.proposalNote} aria-label={copyPt.proposalUnderAssessment}>
      <div>
        <strong>{proposal.name}</strong>
        <p>
          {proposal.benefit} <span>{proposal.cost}</span>
        </p>
      </div>
      <div className={styles.inlineActions}>
        <Button size="sm" variant="ghost" onClick={() => reset(!empty)}>
          {empty ? copyPt.loadExample : copyPt.testWithoutRecords}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={copyPt.restartSimulation}
          onClick={() => reset(false)}
        >
          <RotateCcw aria-hidden="true" />
        </Button>
      </div>
    </aside>
  );
}

function EmbeddedRecords({ mode, vm }: { mode: Mode; vm: WorkshopView }): ReactElement {
  return (
    <>
      <header className={styles.sectionTitle}>
        <div>
          <h2>{copyPt.educationalFollowUp}</h2>
          <p>
            {vm.activeCount} {copyPt.openInterventionsWithSeparator} {vm.state.occurrences.length}{" "}
            {copyPt.incidents2}
          </p>
        </div>
        {mode !== "review" && <NewRecord vm={vm} primary />}
      </header>
      {vm.state.cases.length + vm.state.occurrences.length === 0 ? (
        <EmptyState vm={vm} />
      ) : (
        <>
          {mode === "journal" && <JournalRecords vm={vm} />}
          {mode === "desk" && <DeskRecords vm={vm} />}
          {mode === "review" && (
            <>
              <ReviewQueue vm={vm} />
              <ReviewRecords vm={vm} />
            </>
          )}
        </>
      )}
    </>
  );
}

function JournalProfile({ vm }: { vm: WorkshopView }): ReactElement {
  return (
    <div className={styles.journalProfile}>
      <Identity />
      <div className={styles.journalGrid}>
        <section className={styles.journalMain} aria-label={copyPt.studentsCourse}>
          <div className={styles.sectionTitle}>
            <div>
              <h2>{copyPt.studentsCourse}</h2>
              <p>{copyPt.reportsCombinedAndResultsInTheSamePlace}</p>
            </div>
            <NewRecord vm={vm} primary />
          </div>
          {vm.state.cases.length + vm.state.occurrences.length === 0 ? (
            <EmptyState vm={vm} />
          ) : (
            <JournalRecords vm={vm} />
          )}
        </section>
        <StudentContext />
      </div>
    </div>
  );
}

function DeskProfile({ vm }: { vm: WorkshopView }): ReactElement {
  return (
    <div className={styles.deskProfile}>
      <div className={styles.deskIdentity}>
        <Identity compact />
        <p>
          {copyPt.beatrizAlbuquerque}
          <br />
          <span>{copyPt.segAndQua14H15H30}</span>
        </p>
        <p>
          {copyPt.attendance} <strong>93%</strong>
          <span>{copyPt.overallAverage7675}</span>
        </p>
      </div>
      <div className={styles.deskTitle}>
        <div>
          <h2>{copyPt.monitoring}</h2>
          <p>
            {vm.activeCount} {copyPt.openInterventionsWithSeparator} {vm.state.occurrences.length}{" "}
            {copyPt.reports}
          </p>
        </div>
        <NewRecord vm={vm} />
      </div>
      {vm.state.cases.length + vm.state.occurrences.length === 0 ? (
        <EmptyState vm={vm} />
      ) : (
        <DeskRecords vm={vm} />
      )}
      <details className={styles.archive}>
        <summary>
          {copyPt.academicDataAndFamily} <ChevronDown aria-hidden="true" />
        </summary>
        <StudentContext />
      </details>
    </div>
  );
}

function ReviewProfile({ vm }: { vm: WorkshopView }): ReactElement {
  return (
    <div className={styles.reviewProfile}>
      <aside className={styles.reviewSidebar}>
        <Identity />
        <StudentContext />
      </aside>
      <section className={styles.reviewMain} aria-label={copyPt.reviewOfMonitoring}>
        <header className={styles.reviewHeading}>
          <div>
            <h2>{copyPt.nextConversation}</h2>
            <p>{copyPt.resumeDealRegisterWhatsChangedSetHowContinue}</p>
          </div>
          <span>{copyPt.value13Oct2026}</span>
        </header>
        <ReviewQueue vm={vm} />
        <ReviewRecords vm={vm} />
        <details className={styles.mobileContext}>
          <summary>{copyPt.classAndFamily}</summary>
          <StudentContext />
        </details>
      </section>
    </div>
  );
}

function ReviewCase({ row, vm }: { row: Case; vm: WorkshopView }): ReactElement {
  return (
    <article className={styles.reviewCase}>
      <div className={styles.reviewMeta}>
        <Status row={row} />
        <span data-overdue={isOverdue(row)}>
          <CalendarClock aria-hidden="true" />
          {isOverdue(row) ? copyPt.reviewOverdue : copyPt.reviewUntil} ·{" "}
          {row.due || copyPt.noDeadline}
        </span>
      </div>
      <h3>{row.title}</h3>
      <p className={styles.muted}>
        {row.teacher} {copyPt.bulletResponsibleForThePerformance}
      </p>
      <section className={styles.commitment}>
        <h4>{copyPt.theDeal}</h4>
        <p>{row.nextStep}</p>
      </section>
      <LatestReturn row={row} />
      <div className={styles.reviewAction}>
        <Button onClick={() => vm.open(row.status === "OPEN" ? "start" : "note", row.id)}>
          {row.status === "OPEN" ? copyPt.startActing : copyPt.registerEvolution}
          <ArrowRight aria-hidden="true" />
        </Button>
        <Button variant="ghost" onClick={() => vm.open("conclude", row.id)}>
          {copyPt.concludeIntervention}
        </Button>
      </div>
      <details className={styles.archive}>
        <summary>
          {copyPt.objectiveHistoryAndIncidents} <ChevronDown aria-hidden="true" />
        </summary>
        <CaseDetail
          row={row}
          state={vm.state}
          open={vm.open}
          select={vm.setSelection}
          focus={false}
        />
      </details>
    </article>
  );
}

function JournalRecords({ vm }: { vm: WorkshopView }): ReactElement {
  return (
    <>
      <section className={styles.openPlans}>
        <h3>
          {copyPt.inFollowUp} <span>{vm.activeCount}</span>
        </h3>
        {vm.state.cases
          .filter((row) => row.status !== "CONCLUDED")
          .map((row) => (
            <CaseLink key={row.id} row={row} vm={vm} />
          ))}
      </section>
      {vm.selectedCase && (
        <div className={styles.inlineDetail}>
          <Button size="sm" variant="ghost" onClick={() => vm.setSelection(null)}>
            <ArrowLeft aria-hidden="true" />
            {copyPt.backToTheCourse}
          </Button>
          <Detail vm={vm} />
        </div>
      )}
      <h3 className={styles.timelineTitle}>{copyPt.lessonRecords}</h3>
      <LessonJournal vm={vm} />
      <details className={styles.archive}>
        <summary>
          {copyPt.interventionsCompleted} <ChevronDown aria-hidden="true" />
        </summary>
        {vm.state.cases
          .filter((row) => row.status === "CONCLUDED")
          .map((row) => (
            <CaseLink key={row.id} row={row} vm={vm} />
          ))}
      </details>
    </>
  );
}

function LessonJournal({ vm }: { vm: WorkshopView }): ReactElement {
  const events = vm.state.occurrences.toSorted((left, right) => {
    return sortable(right.lesson).localeCompare(sortable(left.lesson));
  });
  return (
    <ol className={styles.journal}>
      {events.map((row) => (
        <li key={row.id}>
          <div className={styles.eventDate}>
            <BookOpen aria-hidden="true" />
            <span>{row.lesson.split(" · ")[0]}</span>
          </div>
          <article>
            <p className={styles.muted}>
              {row.category} {copyPt.beatrizAlbuquerqueLabel}
            </p>
            <h3>{row.title}</h3>
            <p>{row.body}</p>
            <div className={styles.response}>
              <span>{copyPt.inLesson2}</span>
              <p>{row.response || copyPt.noInitialResponseRecorded}</p>
            </div>
            <div className={styles.inlineActions}>
              <Button size="sm" variant="secondary" onClick={() => vm.open("create", row.id)}>
                {copyPt.organizeIntervention}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => vm.setSelection({ type: "occurrence", id: row.id })}
              >
                {copyPt.seeAccountAndLinks}
              </Button>
            </div>
            {vm.selectedOccurrence?.id === row.id && <Detail vm={vm} />}
          </article>
        </li>
      ))}
    </ol>
  );
}

export function DeskRecords({ vm }: { vm: WorkshopView }): ReactElement {
  const [scope, setScope] = useState("all");
  const query = vm.search.toLocaleLowerCase("pt-BR");
  const cases = vm.state.cases.filter(
    (row) =>
      row.title.toLocaleLowerCase("pt-BR").includes(query) &&
      (scope === "all" ||
        (scope === "closed" ? row.status === "CONCLUDED" : row.status !== "CONCLUDED")),
  );
  const occurrences =
    scope === "closed"
      ? []
      : vm.state.occurrences.filter((row) => row.title.toLocaleLowerCase("pt-BR").includes(query));
  return (
    <div className={styles.desk} data-selected={vm.selection !== null}>
      <DeskRail vm={vm} cases={cases} occurrences={occurrences} scope={scope} setScope={setScope} />
      <section className={styles.deskDetail} aria-label={copyPt.registrationDetail}>
        <div className={styles.mobileBack}>
          <Button size="sm" variant="ghost" onClick={() => vm.setSelection(null)}>
            <ArrowLeft aria-hidden="true" />
            {copyPt.allRecords}
          </Button>
        </div>
        <Detail vm={vm} fallback={cases[0]} />
      </section>
    </div>
  );
}

function DeskRail({
  vm,
  cases,
  occurrences,
  scope,
  setScope,
}: {
  vm: WorkshopView;
  cases: Case[];
  occurrences: WorkshopView["occurrences"];
  scope: string;
  setScope: (value: string) => void;
}): ReactElement {
  return (
    <aside className={styles.deskRail} aria-label={copyPt.studentRecords}>
      <DeskControls vm={vm} scope={scope} setScope={setScope} />
      <h3>{copyPt.interventions}</h3>
      {cases.map((row) => (
        <CaseLink key={row.id} row={row} vm={vm} />
      ))}
      {cases.length === 0 && <p className={styles.muted}>{copyPt.noInterventionInThisFilter}</p>}
      <h3>{copyPt.lessonReports}</h3>
      {occurrences.map((row) => (
        <button
          type="button"
          className={styles.occurrenceLink}
          key={row.id}
          aria-pressed={vm.selectedOccurrence?.id === row.id}
          onClick={() => vm.setSelection({ type: "occurrence", id: row.id })}
        >
          <small>{row.lesson}</small>
          <strong>{row.title}</strong>
        </button>
      ))}
    </aside>
  );
}

function ReviewQueue({ vm }: { vm: WorkshopView }): ReactElement {
  const [index, setIndex] = useState(0);
  const queue = vm.state.cases
    .filter((row) => row.status !== "CONCLUDED")
    .toSorted((left, right) => Number(isOverdue(right)) - Number(isOverdue(left)));
  const position = Math.min(index, Math.max(queue.length - 1, 0));
  const current = queue[position];
  return (
    <>
      {current ? (
        <>
          <div className={styles.reviewNavigation}>
            <span>
              {position + 1} {copyPt.of} {queue.length} {copyPt.openInterventions}
            </span>
            <div className={styles.inlineActions}>
              <Button
                size="sm"
                variant="ghost"
                aria-label={copyPt.previousIntervention}
                disabled={position === 0}
                onClick={() => setIndex(position - 1)}
              >
                <ArrowLeft aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={copyPt.nextIntervention}
                disabled={position === queue.length - 1}
                onClick={() => setIndex(position + 1)}
              >
                <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </div>
          <ReviewCase row={current} vm={vm} />
        </>
      ) : (
        <section className={styles.reviewClear}>
          <Check aria-hidden="true" />
          <h3>{copyPt.noOpenIntervention}</h3>
          <p>{copyPt.pleaseReferPreviousRecordsOrStartNewFollowUp}</p>
        </section>
      )}
    </>
  );
}

function ReviewRecords({ vm }: { vm: WorkshopView }): ReactElement {
  return (
    <div className={styles.reviewRecords}>
      <div className={styles.sectionTitle}>
        <h3>{copyPt.studentRecords}</h3>
        <NewRecord vm={vm} primary={vm.activeCount === 0} />
      </div>
      {vm.selectedCase || vm.selectedOccurrence ? (
        <>
          <Button size="sm" variant="ghost" onClick={() => vm.setSelection(null)}>
            <ArrowLeft aria-hidden="true" />
            {copyPt.closeLog}
          </Button>
          <Detail vm={vm} />
        </>
      ) : (
        <details className={styles.archive}>
          <summary>
            {copyPt.seeCompletedReportsAndInterventions} <ChevronDown aria-hidden="true" />
          </summary>
          {vm.state.occurrences.map((row) => (
            <button
              className={styles.occurrenceLink}
              type="button"
              key={row.id}
              onClick={() => vm.setSelection({ type: "occurrence", id: row.id })}
            >
              <small>{row.lesson}</small>
              <strong>{row.title}</strong>
            </button>
          ))}
          {vm.state.cases
            .filter((row) => row.status === "CONCLUDED")
            .map((row) => (
              <CaseLink key={row.id} row={row} vm={vm} />
            ))}
        </details>
      )}
    </div>
  );
}

function LatestReturn({ row }: { row: Case }): ReactElement {
  const latest = row.history[0];
  return (
    <section className={styles.lastReturn}>
      <h4>{copyPt.lastReturn}</h4>
      {latest ? (
        <>
          <p>{latest.body}</p>
          <small>{latest.date}</small>
        </>
      ) : (
        <p>{copyPt.thePerformanceHasntStartedYet}</p>
      )}
    </section>
  );
}

function DeskControls({
  vm,
  scope,
  setScope,
}: {
  vm: WorkshopView;
  scope: string;
  setScope: (value: string) => void;
}): ReactElement {
  return (
    <>
      {" "}
      <Input
        size="sm"
        aria-label={copyPt.searchInFollowUp}
        placeholder={copyPt.searchRecord}
        value={vm.search}
        onChange={(event) => vm.setSearch(event.target.value)}
      />
      <SegmentedControl
        aria-label={copyPt.recordStatus}
        value={scope}
        onValueChange={(value) => {
          if (value) setScope(value);
        }}
      >
        <SegmentedControlItem value="all">{copyPt.all}</SegmentedControlItem>
        <SegmentedControlItem value="active">{copyPt.outstanding}</SegmentedControlItem>
        <SegmentedControlItem value="closed">{copyPt.completedPlural}</SegmentedControlItem>
      </SegmentedControl>
    </>
  );
}

function sortable(value: string): string {
  return value.split(" · ")[0]!.split("/").toReversed().join("");
}
