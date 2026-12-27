"use client";
import { useEffect, useMemo, useRef } from "react";
import { saoPauloDateOnly } from "@lazuli/domain";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { clearPendingWrite, notePendingWrite, readPendingWrite } from "./pending-write";
import type { Load } from "./store";
import { useLedgerSaving, type LedgerSaving, type LedgerTransport } from "./use-ledger-saving";

const FRESH_MS = 30_000;

/** One read opens the page; every write answers with the whole ledger, so nothing is read twice. */
export function useStudentLedger(studentId: string): {
  saving: LedgerSaving;
  today: string;
  load: Load;
} {
  const utils = trpc.useUtils();
  const key = useMemo(() => ({ studentId }), [studentId]);
  const query = trpc.finance.studentLedger.useQuery(key, { staleTime: FRESH_MS });
  const save = trpc.finance.saveStudentLedger.useMutation();
  const revert = trpc.finance.revertStudentLedger.useMutation();
  const transport = useMemo<LedgerTransport>(
    () => ({
      save: async (input) => {
        notePendingWrite(input);
        const answer = await save.mutateAsync(input);
        clearPendingWrite(studentId);
        return answer;
      },
      revert: (input) => revert.mutateAsync(input),
      keep: async (ledger) => {
        await utils.finance.studentLedger.cancel(key);
        utils.finance.studentLedger.setData(key, ledger);
        // Other screens read the same money in their own shape.
        void utils.finance.studentSummary.invalidate(key);
      },
      isConflict: (error) =>
        error instanceof Error &&
        "data" in error &&
        typeof error.data === "object" &&
        error.data !== null &&
        "code" in error.data &&
        error.data.code === "CONFLICT",
    }),
    // The mutation objects change on every render; what they send does not.
    [save.mutateAsync, revert.mutateAsync, utils, key, studentId],
  );
  const saving = useLedgerSaving({
    server: query.data,
    transport,
    refetch: () => void query.refetch(),
    onLostFailure: (text) =>
      toastManager.add({
        title: copyPt.ledgerNotSaved,
        description: text,
        type: "error",
      }),
  });
  useInterruptedWrite(studentId, query.data);
  return {
    saving,
    today: query.data?.today ?? saoPauloDateOnly(new Date()),
    load: { failed: query.isError && !query.data, retry: () => void query.refetch() },
  };
}

/** The tab closed or the network dropped in the middle of a save: say whether it was saved. */
function useInterruptedWrite(
  studentId: string,
  ledger: { changes: { id: string }[] } | undefined,
): void {
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!ledger || told.current === studentId) return;
    told.current = studentId;
    const pending = readPendingWrite(studentId);
    if (!pending) return;
    clearPendingWrite(studentId);
    const saved = ledger.changes.some(({ id }) => id === pending.commandId);
    toastManager.add({
      title: formatMessage(saved ? copyPt.ledgerWasSaved : copyPt.ledgerWasNotSaved, pending.text),
      type: saved ? "success" : "warning",
    });
  }, [studentId, ledger]);
}
