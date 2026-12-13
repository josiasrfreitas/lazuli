"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { parseAsString, useQueryState } from "nuqs";
import { Pencil } from "lucide-react";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import { fileListRefreshInterval } from "~/features/assessment-files/polling";
import { Panel } from "~/features/teacher-workspace/kit/kit";
import { TeacherQueryState } from "~/features/teacher-workspace/shared";
import { AssessmentLoading } from "../assessment-loading";
import { AssessmentEntryDialog } from "../assessment-entry-dialog";
import { AssessmentStatusBadge } from "../assessment-summary";
import { UnidentifiedFiles } from "../assessment-workspace";
import { AcademicProgressChart } from "../progress-chart";
import {
  ASSESSMENT_ROW_ORDER,
  COMPETENCE_LABELS,
  PASS,
  PHASE_LABELS,
  PHASES,
  type Assessment,
  type Competence,
  type Phase,
} from "../shared";
import { currentScore, formatScore, scoreTone } from "./grade-model";
import styles from "./student-grades.module.css";

type Editing = { competence: Competence; phase: Phase; trigger: HTMLButtonElement };

/** The student's grades for the teacher: competences at a glance, evolution and observations. */
export function TeacherStudentGrades({ studentId }: { studentId: string }): ReactElement {
  const [selected, setSelected] = useQueryState("progresso", parseAsString);
  const query = trpc.assessments.student.useQuery({ studentId });
  const rows = query.data ?? [];
  const active =
    rows.find((row) => row.progressId === selected) ?? rows.find((row) => row.current) ?? rows[0];
  return (
    <div className="grid min-w-0 gap-4 pt-4">
      <TeacherQueryState
        label={copyPt.loadingGrades}
        loading={<AssessmentLoading heading />}
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {rows.length > 1 && active && (
        <SegmentedControl
          wrap
          aria-label={copyPt.stage}
          value={active.progressId}
          onValueChange={(value) => {
            if (value) void setSelected(value);
          }}
        >
          {rows.map((row) => (
            <SegmentedControlItem key={row.progressId} value={row.progressId}>
              {row.stage.name}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      )}
      {active && <StageGrades key={active.progressId} data={active} />}
      {query.data?.length === 0 && (
        <Panel>
          <p className="text-sm text-muted-foreground">
            {copyPt.noAssessmentUnderYourResponsibility}
          </p>
        </Panel>
      )}
    </div>
  );
}

function StageGrades({ data }: { data: Assessment }): ReactElement {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [notice, setNotice] = useState("");
  const files = trpc.assessmentFiles.list.useQuery(
    { progressId: data.progressId },
    { refetchInterval: (query) => fileListRefreshInterval(query.state.data) },
  );
  const unidentified = files.data?.filter((file) => !file.competence) ?? [];
  return (
    <>
      <Panel
        title={data.stage.name}
        description={formatMessage(
          copyPt.formatSince4,
          data.stage.track.name,
          formatDateOnlyBR(data.startedOn),
          data.class.name,
        )}
        action={<AssessmentStatusBadge data={data} />}
        labelledBy="student-stage-grades"
      >
        <div className={styles.competences}>
          {ASSESSMENT_ROW_ORDER.map((competence) => (
            <CompetenceCard
              key={competence}
              data={data}
              competence={competence}
              onEdit={(phase, trigger) => {
                setNotice("");
                setEditing({ competence, phase, trigger });
              }}
            />
          ))}
        </div>
        <p className={styles.hint} role="status">
          {notice || copyPt.tapSkillLaunchCorrectOrCommentPartialAverageUnit}
        </p>
        <UnidentifiedFiles rows={unidentified} refresh={() => void files.refetch()} />
      </Panel>
      <div className={styles.columns}>
        <Panel>
          <AcademicProgressChart data={data} />
        </Panel>
        <Observations data={data} />
      </div>
      {editing && (
        <AssessmentEntryDialog
          data={data}
          competence={editing.competence}
          initialPhase={editing.phase}
          trigger={editing.trigger}
          onSaved={setNotice}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** Opens the unit the teacher most likely needs next for this competence. */
function nextPhase(data: Assessment, competence: Competence): Phase {
  const result = data.results.find((row) => row.competence === competence);
  if (!result || result.blockOne === null) return "BLOCK_ONE";
  if (result.blockTwo === null) return "BLOCK_TWO";
  if (result.average !== null && result.average < PASS && result.recovery === null)
    return "RECOVERY";
  return "BLOCK_ONE";
}

function CompetenceCard({
  data,
  competence,
  onEdit,
}: {
  data: Assessment;
  competence: Competence;
  onEdit: (phase: Phase, trigger: HTMLButtonElement) => void;
}): ReactElement {
  const result = data.results.find((row) => row.competence === competence);
  const score = currentScore(result);
  const tone = scoreTone(score.value);
  const units = unitScores(result);
  return (
    <button
      type="button"
      className={styles.card}
      data-tone={tone}
      aria-haspopup="dialog"
      aria-label={formatMessage(
        copyPt.formatEditGrades,
        COMPETENCE_LABELS[competence],
        score.value === null ? copyPt.notNoticed : formatScore(score.value),
      )}
      onClick={(event) => onEdit(nextPhase(data, competence), event.currentTarget)}
    >
      <span className={styles.cardHead}>
        <span className={styles.cardLabel}>{COMPETENCE_LABELS[competence]}</span>
        <Pencil className="size-4" aria-hidden="true" />
      </span>
      <span className={styles.cardValue}>
        {formatScore(score.value)}
        {score.partial && "*"}
      </span>
      <span className={styles.units}>
        {units.map(([label, value]) => (
          <span key={label}>
            {label} <strong>{formatScore(value)}</strong>
          </span>
        ))}
      </span>
    </button>
  );
}

function unitScores(result: Assessment["results"][number] | undefined): [string, number | null][] {
  const units: [string, number | null][] = [
    ["U1", result?.blockOne ?? null],
    ["U2", result?.blockTwo ?? null],
  ];
  if (result?.recovery !== null && result?.recovery !== undefined)
    units.push(["Rec.", result.recovery]);
  return units;
}

function Observations({ data }: { data: Assessment }): ReactElement {
  const rows = (data.observations ?? []).toSorted(
    (left, right) =>
      ASSESSMENT_ROW_ORDER.indexOf(left.competence) -
        ASSESSMENT_ROW_ORDER.indexOf(right.competence) ||
      PHASES.indexOf(left.phase) - PHASES.indexOf(right.phase),
  );
  return (
    <Panel title={copyPt.notes2} description={copyPt.writtenWhenLaunchingOrCorrectingTheGrades}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {copyPt.noObservationYetTapCompetencyRecordWhatFollow}
        </p>
      ) : (
        <ul className={styles.notes}>
          {rows.map((row) => (
            <li key={`${row.phase}/${row.competence}`}>
              <span className={styles.noteMeta}>
                {COMPETENCE_LABELS[row.competence]} · {PHASE_LABELS[row.phase]}
              </span>
              <p className={styles.noteText}>{row.notes}</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
