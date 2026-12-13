import copyPt from "../../../i18n/pt";
import type { AssessmentSave } from "@lazuli/validators";
import { COMPETENCES, PASS, MAX, type Assessment, type Competence, type Phase } from "../shared";

type Result = Assessment["results"][number];
export type ScoreTone = "pass" | "below" | "empty";
export type CurrentScore = { value: number | null; partial: boolean };

/**
 * The figure a teacher reads for a competence today: the final result once both units exist
 * (recovery replaces it), otherwise the mean of the units already recorded, flagged as partial.
 */
export function currentScore(result?: Result): CurrentScore {
  if (!result) return { value: null, partial: false };
  if (result.effective !== null) return { value: result.effective, partial: false };
  const units = [result.blockOne, result.blockTwo].filter((score) => score !== null);
  if (units.length === 0) return { value: null, partial: false };
  return { value: units.reduce((sum, score) => sum + score, 0) / units.length, partial: true };
}

export function scoreTone(value: number | null): ScoreTone {
  if (value === null) return "empty";
  return value >= PASS ? "pass" : "below";
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export type CompetenceAverage = { competence: Competence; average: number | null; count: number };

export function competenceAverages(rows: Assessment[]): CompetenceAverage[] {
  return COMPETENCES.map((competence) => {
    const values = rows.flatMap((row) => {
      const { value } = currentScore(row.results.find((item) => item.competence === competence));
      return value === null ? [] : [value];
    });
    return { competence, average: mean(values), count: values.length };
  });
}

/** Class mean of every student's current competence figures. */
export function classAverage(rows: Assessment[]): number | null {
  return mean(
    rows.flatMap((row) =>
      row.results.flatMap((result) => {
        const { value } = currentScore(result);
        return value === null ? [] : [value];
      }),
    ),
  );
}

const SCORE_PATTERN = /^\d{1,3}(?:[.,]\d)?$/u;

/** Parses a typed score in Brazilian notation. Messages stay in Portuguese (issue #186). */
export function parseScore(text: string): { value: number | null; error: string | null } {
  const trimmed = text.trim();
  if (trimmed === "") return { value: null, error: null };
  if (!SCORE_PATTERN.test(trimmed)) return { value: null, error: copyPt.useNumbers0100EvenDecimal };
  const value = Number(trimmed.replace(",", "."));
  if (value > MAX) return { value: null, error: copyPt.gradesRangeFrom0To100 };
  return { value, error: null };
}

export function formatScore(value: number | null): string {
  if (value === null) return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value);
}

export function scoreText(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value).replace(".", ",");
}

export type BatchSlot = { phase: Phase; competence: Competence };
export type BatchDraft = { score: string; notes: string };
export type BatchBaseline = BatchDraft & { assessedOn: string | null; reason: string | null };

export function batchBaseline(row: Assessment, slot: BatchSlot): BatchBaseline {
  const grade = row.grades.find(
    (item) => item.phase === slot.phase && item.competence === slot.competence,
  );
  const note = row.observations?.find(
    (item) => item.phase === slot.phase && item.competence === slot.competence,
  );
  return {
    score: scoreText(grade?.score),
    notes: note?.notes ?? "",
    assessedOn: grade?.assessedOn ?? null,
    reason: grade?.reason ?? null,
  };
}

export function draftChanged(draft: BatchDraft | undefined, baseline: BatchBaseline): boolean {
  if (!draft) return false;
  return draft.score.trim() !== baseline.score || draft.notes.trim() !== baseline.notes.trim();
}

/** Why a student cannot take this slot in a class entry, if anything blocks it. */
export function slotBlocker(row: Assessment, slot: BatchSlot): string | null {
  if (slot.phase !== "RECOVERY") return null;
  const units = row.grades.filter(
    (grade) => grade.competence === slot.competence && grade.phase !== "RECOVERY",
  );
  return units.length < 2 ? copyPt.registerBothUnitsBeforeRecovery : null;
}

export type BatchEntryError = { progressId: string; message: string };
export type BatchPlan =
  | { ok: true; entries: AssessmentSave[] }
  | { ok: false; errors: BatchEntryError[] };

type BatchInput = {
  rows: Assessment[];
  drafts: Record<string, BatchDraft>;
  slot: BatchSlot;
  assessedOn: string;
  recoveryReason: string;
  correctionReason: string;
};

/** Builds one save per changed student, carrying unchanged grades exactly as recorded. */
export function planBatch(input: BatchInput): BatchPlan {
  const entries: AssessmentSave[] = [];
  const errors: BatchEntryError[] = [];
  for (const row of input.rows) {
    const planned = planRow(row, input);
    if (!planned) continue;
    if ("message" in planned) errors.push(planned);
    else entries.push(planned);
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, entries };
}

function planRow(row: Assessment, input: BatchInput): AssessmentSave | BatchEntryError | null {
  const baseline = batchBaseline(row, input.slot);
  const draft = input.drafts[row.progressId];
  if (!draft || !draftChanged(draft, baseline)) return null;
  const parsed = parseScore(draft.score);
  const correcting = draft.score.trim() !== baseline.score && Boolean(row.confirmedAt);
  const recovery = input.slot.phase === "RECOVERY" && parsed.value !== null;
  const recoveryReason = recoveryReasonFor(input, baseline);
  const message = rowError({
    parsed,
    baseline,
    correcting,
    correctionReason: input.correctionReason,
    missingRecovery: recovery && !recoveryReason,
  });
  if (message) return { progressId: row.progressId, message };
  return buildEntry(row, {
    slot: input.slot,
    score: parsed.value,
    assessedOn: assessedOnFor(parsed.value, {
      baseline: baseline.assessedOn,
      batch: input.assessedOn,
    }),
    reason: recovery ? recoveryReason : null,
    notes: draftNotes(draft),
    correctionReason: correcting ? input.correctionReason.trim() : null,
  });
}

function buildEntry(
  row: Assessment,
  grade: {
    slot: BatchSlot;
    score: number | null;
    assessedOn: string | null;
    reason: string | null;
    notes: string | null;
    correctionReason: string | null;
  },
): AssessmentSave {
  return {
    progressId: row.progressId,
    version: row.version,
    ...(grade.correctionReason === null ? {} : { correctionReason: grade.correctionReason }),
    grades: [
      {
        ...grade.slot,
        score: grade.score,
        assessedOn: grade.assessedOn,
        reason: grade.reason,
        notes: grade.notes,
      },
    ],
  };
}

/** A correction keeps the day the assessment happened; only new scores take the batch date. */
function assessedOnFor(
  score: number | null,
  dates: { baseline: string | null; batch: string },
): string | null {
  return score === null ? null : (dates.baseline ?? dates.batch);
}

function draftNotes(draft: BatchDraft): string | null {
  return draft.notes.trim() || null;
}

function recoveryReasonFor(
  input: BatchInput,
  baseline: ReturnType<typeof batchBaseline>,
): string | null {
  return input.recoveryReason.trim() || baseline.reason;
}

function rowError(check: {
  parsed: ReturnType<typeof parseScore>;
  baseline: ReturnType<typeof batchBaseline>;
  correcting: boolean;
  correctionReason: string;
  missingRecovery: boolean;
}): string | null {
  if (check.parsed.error) return check.parsed.error;
  if (check.parsed.value === null && check.baseline.score !== "")
    return copyPt.toRemoveAGradeOpenTheStudentsGrades;
  if (check.correcting && !check.correctionReason.trim())
    return copyPt.gradesAlreadyConfirmedJustifyTheCorrectionBeforeSaving;
  if (check.missingRecovery) return copyPt.describeTheRecoveryPerformed;
  return null;
}
