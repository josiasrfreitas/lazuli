"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type KeyboardEvent, type ReactElement } from "react";
import { Check, MessageSquarePlus, MessageSquareText } from "lucide-react";
import { Button, Input, Textarea } from "@lazuli/ui";
import { StudentAvatar } from "~/components/student-avatar";
import { formatDateOnlyBR } from "~/lib/format";
import { PASS, type Assessment } from "../shared";
import {
  formatScore,
  parseScore,
  scoreTone,
  type BatchBaseline,
  type BatchDraft,
} from "./grade-model";
import styles from "./batch.module.css";

const NOTE_LIMIT = 2000;

/** Moves to the next student's score on Enter; the last one hands focus to the save action. */
function focusNext(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const form = event.currentTarget.form;
  if (!form) return;
  const fields = [...form.querySelectorAll<HTMLInputElement>("input[data-score]:not(:disabled)")];
  const next = fields[fields.indexOf(event.currentTarget) + 1];
  if (next) {
    next.focus();
    next.select();
    return;
  }
  document.querySelector<HTMLButtonElement>("[data-batch-save]")?.focus();
}

type BatchRowProps = {
  row: Assessment;
  baseline: BatchBaseline;
  draft: BatchDraft | undefined;
  error: string;
  saved: boolean;
  blocker: string | null;
  context: string | null;
  showStage: boolean;
  disabled: boolean;
  onChange: (patch: Partial<BatchDraft>) => void;
};

function rowModel({ draft, baseline, error, disabled, blocker }: BatchRowProps): {
  score: string;
  notes: string;
  parsed: ReturnType<typeof parseScore>;
  tone: ReturnType<typeof scoreTone>;
  message: string;
  locked: boolean;
} {
  const score = draft?.score ?? baseline.score;
  const parsed = parseScore(score);
  return {
    score,
    notes: draft?.notes ?? baseline.notes,
    parsed,
    tone: parsed.error ? "below" : scoreTone(parsed.value),
    message: error || parsed.error || "",
    locked: disabled || Boolean(blocker),
  };
}

function rowState(message: string, saved: boolean): "idle" | "saved" | "error" {
  if (message) return "error";
  return saved ? "saved" : "idle";
}

export function BatchRow(props: BatchRowProps): ReactElement {
  const { row, baseline, blocker, disabled, onChange } = props;
  const { score, notes, parsed, tone, message, locked } = rowModel(props);
  const [noteOpen, setNoteOpen] = useState(Boolean(baseline.notes));
  const id = `batch-${row.progressId}`;
  return (
    <li
      className={styles.row}
      data-state={rowState(message, props.saved)}
      data-blocked={Boolean(blocker)}
      aria-describedby={message ? `${id}-error` : undefined}
    >
      <RowIdentity {...props} id={id} />
      <div className={styles.entry}>
        <span className={styles.verdict} data-tone={tone} aria-hidden="true">
          {verdict(parsed)}
        </span>
        <span className={styles.dot} data-tone={tone} aria-hidden="true" />
        {!blocker && (
          <NoteToggle
            name={row.student.fullName}
            controls={`${id}-notes`}
            open={noteOpen}
            filled={Boolean(notes.trim())}
            disabled={disabled}
            onToggle={() => setNoteOpen((open) => !open)}
          />
        )}
        <div className={styles.score}>
          <Input
            id={`${id}-score`}
            data-score=""
            size="lg"
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            placeholder="—"
            aria-label={formatMessage(copyPt.formatGradeFor, row.student.fullName)}
            aria-invalid={message ? true : undefined}
            value={score}
            disabled={locked}
            onKeyDown={focusNext}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => onChange({ score: event.target.value })}
          />
        </div>
      </div>
      {(message || noteOpen) && (
        <RowExtra
          id={id}
          name={row.student.fullName}
          message={message}
          noteOpen={noteOpen}
          notes={notes}
          disabled={locked}
          onNotes={(value) => onChange({ notes: value })}
        />
      )}
    </li>
  );
}

function RowExtra({
  id,
  name,
  message,
  noteOpen,
  notes,
  disabled,
  onNotes,
}: {
  id: string;
  name: string;
  message: string;
  noteOpen: boolean;
  notes: string;
  disabled: boolean;
  onNotes: (value: string) => void;
}): ReactElement {
  return (
    <div className={styles.extra}>
      {message && (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {message}
        </p>
      )}
      {noteOpen && (
        <Textarea
          id={`${id}-notes`}
          size="sm"
          rows={2}
          maxLength={NOTE_LIMIT}
          aria-label={formatMessage(copyPt.formatNoteAbout, name)}
          placeholder={copyPt.whatNeedsToBeFollowedUpInThisCompetence}
          value={notes}
          disabled={disabled}
          onChange={(event) => onNotes(event.target.value)}
        />
      )}
    </div>
  );
}

function RowIdentity({
  row,
  baseline,
  saved,
  blocker,
  context,
  showStage,
  id,
}: BatchRowProps & { id: string }): ReactElement {
  return (
    <div className={styles.who}>
      <span className={styles.avatar}>
        <StudentAvatar name={row.student.fullName} colorKey={row.student.id} size="md" />
      </span>
      <div className="min-w-0">
        <label htmlFor={`${id}-score`} className={styles.name}>
          {row.student.fullName}
        </label>
        <span className={styles.hint}>
          {saved && (
            <span className="inline-flex items-center gap-1 text-success">
              <Check className="size-3.5" aria-hidden="true" /> {copyPt.saved}
            </span>
          )}
          {blocker ?? launched(baseline)}
          {!blocker && context && <span>{context}</span>}
          {row.confirmedAt && <span>{copyPt.confirmedByTheCoordination}</span>}
          {showStage && <span>{row.stage.name}</span>}
        </span>
      </div>
    </div>
  );
}

function NoteToggle({
  name,
  controls,
  open,
  filled,
  disabled,
  onToggle,
}: {
  name: string;
  controls: string;
  open: boolean;
  filled: boolean;
  disabled: boolean;
  onToggle: () => void;
}): ReactElement {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-compact-responsive"
      aria-label={
        open
          ? formatMessage(copyPt.formatNoteAboutOpened, name)
          : formatMessage(copyPt.formatAddNoteAbout, name)
      }
      aria-expanded={open}
      aria-controls={controls}
      disabled={disabled}
      onClick={onToggle}
    >
      {filled ? <MessageSquareText aria-hidden="true" /> : <MessageSquarePlus aria-hidden="true" />}
    </Button>
  );
}

function launched(baseline: BatchBaseline): string {
  if (!baseline.score) return copyPt.unnoted;
  const score = formatScore(Number(baseline.score.replace(",", ".")));
  return baseline.assessedOn
    ? formatMessage(copyPt.formatRecordedOn, score, formatDateOnlyBR(baseline.assessedOn))
    : formatMessage(copyPt.formatRecorded, score);
}

function verdict(parsed: ReturnType<typeof parseScore>): string {
  if (parsed.error) return copyPt.invalidGrade;
  if (parsed.value === null) return "";
  return parsed.value >= PASS ? copyPt.enough : formatMessage(copyPt.formatBelow, PASS);
}
