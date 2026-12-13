"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useEffect, useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { parseAsString, parseAsStringLiteral, useQueryState } from "nuqs";
import { Save } from "lucide-react";
import {
  Button,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { maskDateBR } from "~/lib/masks";
import { schoolToday } from "~/features/class-records/calendar-model";
import { SelectControl } from "~/features/classes/form-controls";
import { DiscardRegistrationDialog } from "~/features/shared/discard-registration-dialog";
import { TeacherPage, TeacherQueryState } from "~/features/teacher-workspace/shared";
import { Panel } from "~/features/teacher-workspace/kit/kit";
import { ClassPerformanceLoading } from "../assessment-loading";
import { COMPETENCES, COMPETENCE_LABELS, PASS, PHASES, type Assessment } from "../shared";
import {
  batchBaseline,
  currentScore,
  formatScore,
  slotBlocker,
  type BatchSlot,
} from "./grade-model";
import { useBatchEntry, type BatchEntryState } from "./use-batch-entry";
import { BatchRow } from "./batch-row";
import styles from "./batch.module.css";

const UNIT_LABELS = {
  BLOCK_ONE: copyPt.value1StUnit,
  BLOCK_TWO: copyPt.value2NdUnit,
  RECOVERY: copyPt.remedialWork,
};

/** "Lançar notas da turma": one slot (unit + competence + date), every student in one column. */
export function ClassGradeEntryPage(): ReactElement {
  const [classId] = useQueryState("turma", parseAsString);
  const classes = trpc.assessments.classes.useQuery();
  const current = classes.data?.find((row) => row.id === classId) ?? classes.data?.[0];
  const router = useRouter();
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const back = current ? `/avaliacoes?turma=${current.id}` : "/avaliacoes";
  return (
    <TeacherPage
      title={copyPt.releaseGrades}
      description={current ? `${current.name} · ${current.semester}` : undefined}
      back={back}
      onBack={(event) => {
        if (!dirty) return;
        event.preventDefault();
        setLeaving(true);
      }}
    >
      <TeacherQueryState
        pending={classes.isPending}
        error={classes.error}
        retry={() => void classes.refetch()}
        label={copyPt.loadingClasses}
        loading={<ClassPerformanceLoading />}
      />
      {classes.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">{copyPt.noClassUnderYourResponsibility}</p>
      )}
      {current && <ClassEntry key={current.id} classId={current.id} onDirtyChange={setDirty} />}
      {leaving && (
        <DiscardRegistrationDialog
          copy={LEAVE_COPY}
          onKeep={() => setLeaving(false)}
          onDiscard={() => {
            setLeaving(false);
            router.push(back);
          }}
        />
      )}
    </TeacherPage>
  );
}

const LEAVE_COPY = {
  title: copyPt.discardUnsavedGrades,
  description: copyPt.thereAreGradesThatHaveNotBeenSavedYet,
  consequence: copyPt.ifYouComeBackNowThoseWillBeLost,
  discard: copyPt.discard,
  keep: copyPt.continueLaunching,
};

type DirtyListener = (dirty: boolean) => void;

function ClassEntry({
  classId,
  onDirtyChange,
}: {
  classId: string;
  onDirtyChange: DirtyListener;
}): ReactElement {
  const query = trpc.assessments.class.useQuery({ classId });
  if (query.isPending || query.error)
    return (
      <TeacherQueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        label={copyPt.loadingStudents}
        loading={<ClassPerformanceLoading />}
      />
    );
  if (query.data.length === 0)
    return (
      <Panel>
        <p className="text-sm text-muted-foreground">
          {copyPt.noStudentsWithCurrentCourseInThisClass}
        </p>
      </Panel>
    );
  return <EntryWorkspace rows={query.data} onDirtyChange={onDirtyChange} />;
}

function EntryWorkspace({
  rows,
  onDirtyChange,
}: {
  rows: Assessment[];
  onDirtyChange: DirtyListener;
}): ReactElement {
  const [phase, setPhase] = useQueryState(
    "unidade",
    parseAsStringLiteral(PHASES).withDefault("BLOCK_ONE"),
  );
  const [competence, setCompetence] = useQueryState(
    "competencia",
    parseAsStringLiteral(COMPETENCES).withDefault("ORAL"),
  );
  const [stageId, setStageId] = useQueryState("estagio", parseAsString.withDefault("all"));
  const [pendingSlot, setPendingSlot] = useState<(() => void) | null>(null);
  const stages = [...new Map(rows.map((row) => [row.stage.id, row.stage.name])).entries()];
  const stage = stages.some(([id]) => id === stageId) ? stageId : "all";
  const slot: BatchSlot = { phase, competence };
  const visible = orderForSlot(
    stage === "all" ? rows : rows.filter((row) => row.stage.id === stage),
    slot,
  );
  const entry = useBatchEntry({ rows: visible, slot, today: rows[0]?.today ?? schoolToday() });
  useLeaveGuard(entry.dirty, onDirtyChange);

  function guarded(apply: () => void): void {
    if (entry.dirty) setPendingSlot(() => apply);
    else {
      entry.reset();
      apply();
    }
  }

  return (
    <form
      className="contents"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void entry.submit();
      }}
    >
      <SlotSetup
        slot={slot}
        stage={stage}
        stages={stages}
        entry={entry}
        onPhase={(value) => guarded(() => void setPhase(value))}
        onCompetence={(value) => guarded(() => void setCompetence(value))}
        onStage={(value) => guarded(() => void setStageId(value === "all" ? null : value))}
      />
      <StudentList
        rows={visible}
        slot={slot}
        entry={entry}
        showStage={stages.length > 1 && stage === "all"}
      />
      <SaveBar entry={entry} />
      {pendingSlot && (
        <DiscardRegistrationDialog
          onKeep={() => setPendingSlot(null)}
          onDiscard={() => {
            entry.reset();
            pendingSlot();
            setPendingSlot(null);
          }}
        />
      )}
    </form>
  );
}

function StudentList({
  rows,
  slot,
  entry,
  showStage,
}: {
  rows: Assessment[];
  slot: BatchSlot;
  entry: BatchEntryState;
  showStage: boolean;
}): ReactElement {
  const { phase, competence } = slot;
  return (
    <Panel
      title={`${COMPETENCE_LABELS[competence]} · ${UNIT_LABELS[phase]}`}
      description={formatMessage(
        copyPt.formatEnterMovesToTheNextStudentGradesFrom0,
        rows.length,
        rows.length === 1 ? "aluno" : "alunos",
        PASS,
      )}
      labelledBy="batch-students"
    >
      <ul className={styles.list}>
        {rows.map((row) => (
          <BatchRow
            key={`${row.progressId}/${phase}/${competence}`}
            row={row}
            baseline={batchBaseline(row, slot)}
            draft={entry.drafts[row.progressId]}
            error={entry.errors[row.progressId] ?? ""}
            saved={entry.saved.has(row.progressId)}
            blocker={slotBlocker(row, slot)}
            context={phase === "RECOVERY" ? unitsAverage(row, competence) : null}
            showStage={showStage}
            disabled={entry.pending}
            onChange={(patch) => entry.change(row.progressId, patch)}
          />
        ))}
      </ul>
    </Panel>
  );
}

function SlotSetup({
  slot,
  stage,
  stages,
  entry,
  onPhase,
  onCompetence,
  onStage,
}: {
  slot: BatchSlot;
  stage: string;
  stages: [string, string][];
  entry: BatchEntryState;
  onPhase: (value: BatchSlot["phase"]) => void;
  onCompetence: (value: BatchSlot["competence"]) => void;
  onStage: (value: string) => void;
}): ReactElement {
  return (
    <Panel title={copyPt.whatAreYouThrowing} labelledBy="batch-setup">
      <div className={styles.setup}>
        <div className={styles.setupRow}>
          <SlotChoice
            label={copyPt.unit}
            value={slot.phase}
            options={PHASES.map((item) => ({ value: item, label: UNIT_LABELS[item] }))}
            onChange={(value) => onPhase(value as BatchSlot["phase"])}
          />
          <DateField entry={entry} />
        </div>
        <SlotChoice
          label={copyPt.billingPeriod}
          value={slot.competence}
          options={COMPETENCES.map((item) => ({
            value: item,
            label: COMPETENCE_LABELS[item],
            short: item === "PARTICIPATION" ? copyPt.participation : undefined,
          }))}
          onChange={(value) => onCompetence(value as BatchSlot["competence"])}
        />
        {stages.length > 1 && (
          <div className="w-full sm:w-64">
            <SelectControl
              name="batch-stage"
              label={copyPt.stage}
              value={stage}
              onChange={onStage}
              choices={[
                { value: "all", label: copyPt.allStages },
                ...stages.map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
        )}
        {slot.phase === "RECOVERY" && (
          <Field className="max-w-xl">
            <Label htmlFor="batch-recovery">{copyPt.recoveryCarriedOut}</Label>
            <Input
              id="batch-recovery"
              value={entry.recoveryReason}
              placeholder={copyPt.eGTargetedReviewAndNewOralTest}
              onChange={(event) => entry.setRecoveryReason(event.target.value)}
            />
          </Field>
        )}
      </div>
    </Panel>
  );
}

/** Recovery lists the students who need it first; students who cannot take it yet go last. */
function orderForSlot(rows: Assessment[], slot: BatchSlot): Assessment[] {
  if (slot.phase !== "RECOVERY") return rows;
  const rank = (row: Assessment): number => {
    if (slotBlocker(row, slot)) return 2;
    const { value } = currentScore(row.results.find((item) => item.competence === slot.competence));
    return value !== null && value < PASS ? 0 : 1;
  };
  return rows.toSorted((left, right) => rank(left) - rank(right));
}

function unitsAverage(row: Assessment, competence: BatchSlot["competence"]): string | null {
  const average = row.results.find((item) => item.competence === competence)?.average ?? null;
  return average === null ? null : formatMessage(copyPt.formatUnitAverage, formatScore(average));
}

function SlotChoice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; short?: string | undefined }[];
  onChange: (value: string) => void;
}): ReactElement {
  const id = `batch-${label.toLowerCase()}`;
  return (
    <div className={styles.field}>
      <span id={id} className={styles.fieldLabel}>
        {label}
      </span>
      <SegmentedControl
        aria-labelledby={id}
        className="w-full sm:w-fit"
        value={value}
        onValueChange={(next) => {
          if (next && next !== value) onChange(next);
        }}
      >
        {options.map((option) => (
          <SegmentedControlItem
            key={option.value}
            value={option.value}
            aria-label={option.label}
            className="flex-1 sm:flex-none"
          >
            {option.short ? (
              <>
                <span className="sm:hidden">{option.short}</span>
                <span className="hidden sm:inline">{option.label}</span>
              </>
            ) : (
              option.label
            )}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

function DateField({ entry }: { entry: BatchEntryState }): ReactElement {
  return (
    <Field className="w-40">
      <Label htmlFor="batch-date">{copyPt.dateOfNewGrades}</Label>
      <Input
        id="batch-date"
        inputMode="numeric"
        autoComplete="off"
        placeholder={copyPt.ddMmYyyyLabel}
        value={entry.date}
        invalid={Boolean(entry.dateError)}
        onChange={(event) => entry.setDate(maskDateBR(event.target.value))}
      />
      <FieldError match={Boolean(entry.dateError)}>{entry.dateError}</FieldError>
    </Field>
  );
}

function SaveBar({ entry }: { entry: BatchEntryState }): ReactElement {
  return (
    <div className={styles.bar}>
      {entry.needsCorrection && (
        <Field>
          <Label htmlFor="batch-correction">{copyPt.justificationOfCorrection}</Label>
          <Input
            id="batch-correction"
            size="sm"
            value={entry.correctionReason}
            placeholder={copyPt.whyDidTheConfirmedGradesChange}
            onChange={(event) => entry.setCorrectionReason(event.target.value)}
          />
        </Field>
      )}
      <div className={styles.barMain}>
        <p className={styles.summary} role="status">
          <SaveSummary entry={entry} />
        </p>
        <Button type="submit" data-batch-save="" loading={entry.pending} disabled={!entry.dirty}>
          <Save aria-hidden="true" />
          {copyPt.saveGrades}
        </Button>
      </div>
    </div>
  );
}

function SaveSummary({ entry }: { entry: BatchEntryState }): ReactElement | string {
  if (entry.notice) return <span className={styles.notice}>{entry.notice}</span>;
  if (entry.changedCount === 0) return copyPt.enterTheGradesNothingIsSavedUntilYouConfirm;
  return (
    <>
      <strong>{entry.changedCount}</strong>{" "}
      {entry.changedCount === 1 ? copyPt.change3 : copyPt.changes}
      {entry.belowCount > 0 && (
        <>
          {" · "}
          <strong>{entry.belowCount}</strong> {copyPt.below2} {PASS}
        </>
      )}
    </>
  );
}

function useLeaveGuard(dirty: boolean, onDirtyChange: DirtyListener): void {
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}
