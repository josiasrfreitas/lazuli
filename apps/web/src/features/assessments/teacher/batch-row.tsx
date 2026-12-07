"use client";
import { useState, type KeyboardEvent, type ReactElement } from "react";
import { Check, MessageSquarePlus, MessageSquareText } from "lucide-react";
import { Button, Input, Textarea } from "@lazuli/ui";
import { StudentAvatar } from "~/components/student-avatar";
import { formatDateOnlyBR } from "~/lib/format";
import type { Assessment } from "../shared";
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

export function BatchRow({
  row,
  baseline,
  draft,
  error,
  saved,
  blocker,
  context,
  showStage,
  disabled,
  onChange,
}: {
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
}): ReactElement {
  const score = draft?.score ?? baseline.score;
  const notes = draft?.notes ?? baseline.notes;
  const [noteOpen, setNoteOpen] = useState(Boolean(baseline.notes));
  const parsed = parseScore(score);
  const tone = parsed.error ? "below" : scoreTone(parsed.value);
  const id = `batch-${row.progressId}`;
  const message = error || parsed.error || "";
  let state: "idle" | "saved" | "error" = "idle";
  if (message) state = "error";
  else if (saved) state = "saved";
  return (
    <li
      className={styles.row}
      data-state={state}
      data-blocked={Boolean(blocker)}
      aria-describedby={message ? `${id}-error` : undefined}
    >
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
                <Check className="size-3.5" aria-hidden="true" /> Salvo
              </span>
            )}
            {blocker ?? launched(baseline)}
            {!blocker && context && <span>{context}</span>}
            {row.confirmedAt && <span>Confirmada pela coordenação</span>}
            {showStage && <span>{row.stage.name}</span>}
          </span>
        </div>
      </div>
      <div className={styles.entry}>
        <span className={styles.verdict} data-tone={tone} aria-hidden="true">
          {verdict(parsed)}
        </span>
        <span className={styles.dot} data-tone={tone} aria-hidden="true" />
        {!blocker && (
          <Button
            type="button"
            variant="ghost"
            size="icon-compact-responsive"
            aria-label={
              noteOpen
                ? `Observação sobre ${row.student.fullName} aberta`
                : `Adicionar observação sobre ${row.student.fullName}`
            }
            aria-expanded={noteOpen}
            aria-controls={`${id}-notes`}
            disabled={disabled}
            onClick={() => setNoteOpen((open) => !open)}
          >
            {notes.trim() ? (
              <MessageSquareText aria-hidden="true" />
            ) : (
              <MessageSquarePlus aria-hidden="true" />
            )}
          </Button>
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
            aria-label={`Nota de ${row.student.fullName}`}
            aria-invalid={Boolean(message) || undefined}
            value={score}
            disabled={disabled || Boolean(blocker)}
            onKeyDown={focusNext}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => onChange({ score: event.target.value })}
          />
        </div>
      </div>
      {(message || noteOpen) && (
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
              aria-label={`Observação sobre ${row.student.fullName}`}
              placeholder="O que precisa ser acompanhado nesta competência?"
              value={notes}
              disabled={disabled || Boolean(blocker)}
              onChange={(event) => onChange({ notes: event.target.value })}
            />
          )}
        </div>
      )}
    </li>
  );
}

function launched(baseline: BatchBaseline): string {
  if (!baseline.score) return "Sem nota";
  const score = formatScore(Number(baseline.score.replace(",", ".")));
  return baseline.assessedOn
    ? `Lançada: ${score} em ${formatDateOnlyBR(baseline.assessedOn)}`
    : `Lançada: ${score}`;
}

function verdict(parsed: ReturnType<typeof parseScore>): string {
  if (parsed.error) return "Nota inválida";
  if (parsed.value === null) return "";
  return parsed.value >= 60 ? "Suficiente" : "Abaixo de 60";
}
