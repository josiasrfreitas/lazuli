"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { type ReactElement } from "react";
import { BookOpen, Check, Plus, RotateCcw } from "lucide-react";
import { Badge, Button, Input, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { WorkshopActionDialog } from "./action-form";
import { ACTION_LABELS, applyWorkshopAction, initialWorkshopState } from "./model";

import { DIRECTIONS, type WorkshopView } from "./controller";
import styles from "./workshop.module.css";

export function WorkshopBar({ vm }: { vm: WorkshopView }): ReactElement {
  const { direction, setDirection, state, setSelection } = vm;
  return (
    <header className={styles.workshopBar}>
      <div>
        <strong>{copyPt.monitoringWorkshop}</strong>
        <p>{copyPt.fictitiousDataChangesOnlySessionProposedCompare}</p>
      </div>
      <div className={styles.switcher} aria-label={copyPt.workshopAlternatives}>
        {DIRECTIONS.map((item) => (
          <Button
            key={item.id}
            variant={direction === item.id ? "primary" : "secondary"}
            size="sm"
            aria-pressed={direction === item.id}
            onClick={() => {
              setDirection(item.id);
              setSelection({ type: "case", id: state.cases[0]?.id ?? "" });
            }}
          >
            {item.title}
          </Button>
        ))}
      </div>
    </header>
  );
}
export function DirectionNote({ vm }: { vm: WorkshopView }): ReactElement {
  const { direction, setNotice, chosen, setChosen, option } = vm;
  return (
    <div className={styles.directionNote}>
      <p>
        {option.description} <span>{option.tradeoff}</span>
      </p>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setChosen(direction);
          setNotice(
            formatMessage(copyPt.formatPreferenceSelectedShareYourChoiceInTheChatSo, option.title),
          );
        }}
      >
        <Check aria-hidden="true" />
        {chosen === direction ? copyPt.bookmarkChecked : copyPt.iPreferThisVision}
      </Button>
    </div>
  );
}
export function ProfileHeading(): ReactElement {
  return (
    <div className={styles.profileHeading}>
      <div>
        <p className={styles.breadcrumb}>
          {copyPt.students} <span>/</span> {copyPt.marinaOliveira}
        </p>
        <h1>
          {copyPt.marinaOliveira} <Badge variant="success">{copyPt.activeFeminine}</Badge>
        </h1>
      </div>
      <span className={styles.profileSection}>
        <BookOpen aria-hidden="true" /> {copyPt.academics}
      </span>
    </div>
  );
}
export function ProfileContext(): ReactElement {
  return (
    <section className={styles.context} aria-label={copyPt.academicContextOfTheStudent}>
      <div>
        <h2>
          {copyPt.connect1} <span>{copyPt.teensConnect}</span>
        </h2>
        <p>{copyPt.beatrizAlbuquerqueMonAndWed14001530}</p>
      </div>
      <div>
        <span>{copyPt.attendance}</span>
        <strong>93%</strong>
        <small>{copyPt.value26Of28Lessons}</small>
      </div>
      <div>
        <span>{copyPt.overallAverage}</span>
        <strong>76,75</strong>
        <small>{copyPt.currentStage}</small>
      </div>
      <div>
        <span>{copyPt.guardian}</span>
        <strong className={styles.contactName}>{copyPt.carolinaOliveira}</strong>
        <small>{copyPt.contactAvailableInTheRegistration}</small>
      </div>
    </section>
  );
}
export function WorkspaceHeading({ vm }: { vm: WorkshopView }): ReactElement {
  const { state, activeCount, open } = vm;
  return (
    <header className={styles.sectionHeading}>
      <div>
        <h2>{copyPt.monitoring}</h2>
        <p>
          {activeCount
            ? formatMessage(copyPt.formatOpenInterventions, activeCount)
            : copyPt.noOpenIntervention}{" "}
          · {state.occurrences.length} {copyPt.incidentsRecorded}
        </p>
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" size="sm" onClick={() => open("create")}>
          <Plus aria-hidden="true" />
          {copyPt.newIntervention}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => open("occurrence")}>
          {copyPt.logIncident}
        </Button>
      </div>
    </header>
  );
}
export function WorkspaceFilters({ vm }: { vm: WorkshopView }): ReactElement {
  const { setSelection, filter, setFilter, search, setSearch } = vm;
  return (
    <div className={styles.filters}>
      <SegmentedControl
        aria-label={copyPt.filterInterventions}
        value={filter}
        onValueChange={(value) => {
          setFilter(value ?? "active");
          setSelection(null);
        }}
      >
        <SegmentedControlItem value="active">{copyPt.outstanding}</SegmentedControlItem>
        <SegmentedControlItem value="closed">{copyPt.completedPlural}</SegmentedControlItem>
        <SegmentedControlItem value="all">{copyPt.all}</SegmentedControlItem>
      </SegmentedControl>
      <div className={styles.search}>
        <Input
          aria-label={copyPt.searchRecord}
          name="search"
          autoComplete="off"
          size="sm"
          placeholder={copyPt.searchTheStudentsHistory}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
    </div>
  );
}
export function WorkshopFooter({ vm }: { vm: WorkshopView }): ReactElement {
  const { setState, setSelection, setFilter, setSearch, setNotice } = vm;
  return (
    <footer className={styles.workshopFooter}>
      <p>
        <strong>{copyPt.proposedEntryInStudents}</strong>{" "}
        {copyPt.filterOpenMonitoringIndicationRevisionOverdueCaseHappensProfile}
      </p>
      <div className={styles.actions}>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setState({ cases: [], occurrences: [] });
            setSelection(null);
            setNotice(copyPt.scenarioWithNoRecordsLoaded);
          }}
        >
          {copyPt.viewStudentWithoutRegistration}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setState(initialWorkshopState());
            setSelection({ type: "case", id: "writing" });
            setFilter("active");
            setSearch("");
            setNotice(copyPt.initialScenarioRestored);
          }}
        >
          <RotateCcw aria-hidden="true" />
          {copyPt.resetScenario}
        </Button>
      </div>
    </footer>
  );
}
export function ActionDialog({ vm }: { vm: WorkshopView }): ReactElement | null {
  const { action, state, setAction, setState, setSelection, setFilter, setNotice } = vm;
  if (!action) return null;
  return (
    <WorkshopActionDialog
      kind={action.kind}
      row={state.cases.find((row) => row.id === action.id)}
      sourceId={action.kind === "create" ? action.id : ""}
      occurrences={state.occurrences}
      onClose={() => setAction(null)}
      onSave={(draft) => {
        const id = crypto.randomUUID();
        setState((current) => applyWorkshopAction(current, { ...action, draft, newId: id }));
        setSelection({
          type: ["occurrence", "complement"].includes(action.kind) ? "occurrence" : "case",
          id: ["occurrence", "create"].includes(action.kind) ? id : action.id,
        });
        if (action.kind === "conclude") setFilter("closed");
        if (action.kind === "create" || action.kind === "reopen") setFilter("active");
        setNotice(formatMessage(copyPt.formatSavedInThisSimulation, ACTION_LABELS[action.kind]));
        setAction(null);
      }}
    />
  );
}
