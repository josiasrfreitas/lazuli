"use client";
import { useState } from "react";
import { parseDateBR } from "~/lib/masks";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import type { Assessment } from "../shared";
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

/** Drafts for one slot of a class entry, keyed by progress, and the per-student save. */
export function useBatchEntry({
  rows,
  slot,
  today,
}: {
  rows: Assessment[];
  slot: BatchSlot;
  today: string;
}): BatchEntryState {
  const [drafts, setDrafts] = useState<Record<string, BatchDraft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Set<string>>(() => new Set());
  const [date, setDate] = useState(() => formatDateOnlyBR(today));
  const [dateError, setDateError] = useState("");
  const [recoveryReason, setRecoveryReason] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [notice, setNotice] = useState("");
  const utils = trpc.useUtils();
  const mutation = trpc.assessments.saveBatch.useMutation();

  const changedRows = rows.filter((row) =>
    draftChanged(drafts[row.progressId], batchBaseline(row, slot)),
  );
  const belowCount = changedRows.filter((row) => {
    const value = parseScore(drafts[row.progressId]?.score ?? "").value;
    return value !== null && value < 60;
  }).length;
  const needsCorrection = changedRows.some(
    (row) =>
      row.confirmedAt &&
      (drafts[row.progressId]?.score.trim() ?? "") !== batchBaseline(row, slot).score,
  );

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
    if (!assessedOn || assessedOn > today) {
      setDateError(
        assessedOn ? "A data não pode estar no futuro." : "Informe a data no formato dd/mm/aaaa.",
      );
      return false;
    }
    setDateError("");
    const plan = planBatch({ rows, drafts, slot, assessedOn, recoveryReason, correctionReason });
    if (!plan.ok) {
      setErrors(Object.fromEntries(plan.errors.map((item) => [item.progressId, item.message])));
      setNotice(
        `Revise ${plan.errors.length === 1 ? "1 aluno" : `${plan.errors.length} alunos`} antes de salvar.`,
      );
      return false;
    }
    if (plan.entries.length === 0) return false;
    try {
      const results = await mutation.mutateAsync({ entries: plan.entries });
      const failed = results.filter((item) => !item.ok);
      const ok = results.filter((item) => item.ok).map((item) => item.progressId);
      // Refresh first so saved rows read their new baseline the moment their draft clears.
      await Promise.all([utils.assessments.invalidate(), utils.teacherWorkspace.invalidate()]);
      setErrors(
        Object.fromEntries(failed.map((item) => [item.progressId, item.ok ? "" : item.message])),
      );
      setSaved(new Set(ok));
      setDrafts((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !ok.includes(id))),
      );
      setNotice(
        failed.length === 0
          ? `${ok.length === 1 ? "1 nota salva" : `${ok.length} notas salvas`}.`
          : `${ok.length} salvas · ${failed.length === 1 ? "1 aluno precisa" : `${failed.length} alunos precisam`} de revisão.`,
      );
      if (failed.length === 0) setCorrectionReason("");
      return failed.length === 0;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível salvar as notas.");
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
    setDate: (value) => {
      setDate(value);
      setDateError("");
    },
    setRecoveryReason,
    setCorrectionReason,
    change,
    reset,
    submit,
  };
}
