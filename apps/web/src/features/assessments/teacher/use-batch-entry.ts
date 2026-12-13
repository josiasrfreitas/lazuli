"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type Dispatch, type SetStateAction } from "react";
import { parseDateBR } from "~/lib/masks";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { PASS, type Assessment } from "../shared";
import {
  batchBaseline,
  draftChanged,
  parseScore,
  planBatch,
  type BatchDraft,
  type BatchSlot,
} from "./grade-model";

export type BatchEntryState = {
  drafts: Record<string, BatchDraft>;
  errors: Record<string, string>;
  saved: Set<string>;
  date: string;
  dateError: string;
  recoveryReason: string;
  correctionReason: string;
  changedCount: number;
  belowCount: number;
  needsCorrection: boolean;
  dirty: boolean;
  pending: boolean;
  notice: string;
  setDate: (value: string) => void;
  setRecoveryReason: (value: string) => void;
  setCorrectionReason: (value: string) => void;
  change: (progressId: string, patch: Partial<BatchDraft>) => void;
  reset: () => void;
  submit: () => Promise<boolean>;
};

type UseBatchEntryProps = {
  rows: Assessment[];
  slot: BatchSlot;
  today: string;
};

/** Drafts for one slot of a class entry, keyed by progress, and the per-student save. */
export function useBatchEntry(props: UseBatchEntryProps): BatchEntryState {
  const { rows, slot, today } = props;
  const { drafts, setDrafts, errors, setErrors, saved, setSaved, notice, setNotice, change } =
    useDrafts(rows, slot);
  const { date, dateError, setDateError, changeDate } = useDateField(today);
  const [recoveryReason, setRecoveryReason] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const utils = trpc.useUtils();
  const mutation = trpc.assessments.saveBatch.useMutation();

  const { changedRows, belowCount, needsCorrection } = draftSummary(rows, { drafts, slot });

  function reset(): void {
    setDrafts({});
    setErrors({});
    setSaved(new Set());
    setNotice("");
    setRecoveryReason("");
    setCorrectionReason("");
  }

  async function submit(): Promise<boolean> {
    if (mutation.isPending) return false;
    const assessedOn = parseDateBR(date);
    const problem = dateProblem(assessedOn, today);
    setDateError(problem);
    if (problem || !assessedOn) return false;
    const plan = planBatch({ rows, drafts, slot, assessedOn, recoveryReason, correctionReason });
    if (!plan.ok) {
      setErrors(Object.fromEntries(plan.errors.map((item) => [item.progressId, item.message])));
      const students = countLabel(plan.errors.length, ["aluno", "alunos"]);
      setNotice(formatMessage(copyPt.formatReviewBeforeSaving, students));
      return false;
    }
    if (plan.entries.length === 0) return false;
    try {
      const results = await mutation.mutateAsync({ entries: plan.entries });
      // Refresh first so saved rows read their new baseline the moment their draft clears.
      await Promise.all([utils.assessments.invalidate(), utils.teacherWorkspace.invalidate()]);
      return applyResults(results, {
        setErrors,
        setSaved,
        setDrafts,
        setNotice,
        setCorrectionReason,
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : copyPt.unableToSaveGrades);
      return false;
    }
  }

  return {
    drafts,
    errors,
    saved,
    date,
    dateError,
    recoveryReason,
    correctionReason,
    changedCount: changedRows.length,
    belowCount,
    needsCorrection,
    dirty: changedRows.length > 0,
    pending: mutation.isPending,
    notice,
    setDate: changeDate,
    setRecoveryReason,
    setCorrectionReason,
    change,
    reset,
    submit,
  };
}

type SaveResult = Awaited<
  ReturnType<ReturnType<typeof trpc.assessments.saveBatch.useMutation>["mutateAsync"]>
>[number];

function dateProblem(assessedOn: string | null, today: string): string {
  if (!assessedOn) return copyPt.pleaseEnterTheDateInDdMmYyyy;
  return assessedOn > today ? copyPt.theDateCantBeInTheFuture : "";
}

function countLabel(count: number, [one, many]: [string, string]): string {
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

function saveNotice(saved: number, failed: number): string {
  if (failed === 0) return `${countLabel(saved, [copyPt.savedGrade, copyPt.savedGrades])}.`;
  const review =
    failed === 1 ? copyPt.value1StudentNeeds : formatMessage(copyPt.formatStudentsNeed, failed);
  return formatMessage(copyPt.formatSavedForReview, saved, review);
}

function draftSummary(
  rows: Assessment[],
  { drafts, slot }: { drafts: Record<string, BatchDraft>; slot: BatchSlot },
): { changedRows: Assessment[]; belowCount: number; needsCorrection: boolean } {
  const changedRows = rows.filter((row) =>
    draftChanged(drafts[row.progressId], batchBaseline(row, slot)),
  );
  const belowCount = changedRows.filter((row) => {
    const value = parseScore(drafts[row.progressId]?.score ?? "").value;
    return value !== null && value < PASS;
  }).length;
  const needsCorrection = changedRows.some(
    (row) =>
      row.confirmedAt &&
      (drafts[row.progressId]?.score.trim() ?? "") !== batchBaseline(row, slot).score,
  );
  return { changedRows, belowCount, needsCorrection };
}

function useDrafts(
  rows: Assessment[],
  slot: BatchSlot,
): {
  drafts: Record<string, BatchDraft>;
  setDrafts: Dispatch<SetStateAction<Record<string, BatchDraft>>>;
  errors: Record<string, string>;
  setErrors: Dispatch<SetStateAction<Record<string, string>>>;
  saved: Set<string>;
  setSaved: Dispatch<SetStateAction<Set<string>>>;
  notice: string;
  setNotice: Dispatch<SetStateAction<string>>;
  change: (progressId: string, patch: Partial<BatchDraft>) => void;
} {
  const [drafts, setDrafts] = useState<Record<string, BatchDraft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState("");

  function change(progressId: string, patch: Partial<BatchDraft>): void {
    setDrafts((current) => {
      const row = rows.find((item) => item.progressId === progressId);
      const base =
        current[progressId] ?? (row ? batchBaseline(row, slot) : { score: "", notes: "" });
      return { ...current, [progressId]: { score: base.score, notes: base.notes, ...patch } };
    });
    setErrors((current) => ({ ...current, [progressId]: "" }));
    setSaved((current) => {
      if (!current.has(progressId)) return current;
      const next = new Set(current);
      next.delete(progressId);
      return next;
    });
    setNotice("");
  }

  return { drafts, setDrafts, errors, setErrors, saved, setSaved, notice, setNotice, change };
}

function applyResults(
  results: SaveResult[],
  set: {
    setErrors: Dispatch<SetStateAction<Record<string, string>>>;
    setSaved: Dispatch<SetStateAction<Set<string>>>;
    setDrafts: Dispatch<SetStateAction<Record<string, BatchDraft>>>;
    setNotice: Dispatch<SetStateAction<string>>;
    setCorrectionReason: Dispatch<SetStateAction<string>>;
  },
): boolean {
  const failed = results.filter((item) => !item.ok);
  const ok = results.filter((item) => item.ok).map((item) => item.progressId);
  set.setErrors(
    Object.fromEntries(failed.map((item) => [item.progressId, item.ok ? "" : item.message])),
  );
  set.setSaved(new Set(ok));
  set.setDrafts((current) =>
    Object.fromEntries(Object.entries(current).filter(([id]) => !ok.includes(id))),
  );
  set.setNotice(saveNotice(ok.length, failed.length));
  if (failed.length === 0) set.setCorrectionReason("");
  return failed.length === 0;
}

function useDateField(today: string): {
  date: string;
  dateError: string;
  setDateError: Dispatch<SetStateAction<string>>;
  changeDate: (value: string) => void;
} {
  const [date, setDate] = useState(() => formatDateOnlyBR(today));
  const [dateError, setDateError] = useState("");
  function changeDate(value: string): void {
    setDate(value);
    setDateError("");
  }
  return { date, dateError, setDateError, changeDate };
}
