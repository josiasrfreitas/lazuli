"use client";
import { useEffect, useMemo, useRef } from "react";
import { z } from "zod";
import { saoPauloDateOnly } from "@lazuli/domain";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { isSignedOut } from "../../shared/session-expired";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { clearPendingWrite, notePendingWrite, readPendingWrite } from "./pending-write";
import { useSendProof, type SendProof } from "./proof-uploads";
import type { Load } from "./store";
import { useLedgerSaving, type LedgerSaving, type LedgerTransport } from "./use-ledger-saving";

const FRESH_MS = 30_000;

/** Receiving, taking it back and undoing are saved; the other tasks still say that they are not. */
export const READ_ONLY = true;

const refusalSchema = z.object({
  message: z.string(),
  data: z.object({ code: z.enum(["BAD_REQUEST", "CONFLICT"]) }),
});

/** One read opens the page; every write answers with the whole ledger, so nothing is read twice. */
export function useStudentLedger(studentId: string): {
  saving: LedgerSaving;
  today: string;
  load: Load;
} {
  const utils = trpc.useUtils();
  const key = useMemo(() => ({ studentId }), [studentId]);
  const query = trpc.finance.studentLedger.useQuery(key, { staleTime: FRESH_MS });
  const sendProof = useRef<SendProof>(() => {});
  sendProof.current = useSendProof(studentId);
  const transport = useMemo<LedgerTransport>(
    () => ({
      save: (input) => utils.client.finance.saveStudentLedger.mutate(input),
      revert: (input) => utils.client.finance.revertStudentLedger.mutate(input),
      wasSaved: async (commandId) => {
        const command = { studentId, commandId };
        const { saved } = await utils.client.finance.studentLedgerCommand.query(command);
        return saved;
      },
      look: () => utils.client.finance.studentLedger.query(key),
      attach: ({ paymentId, file }) => sendProof.current(paymentId, file),
      begin: (write) => notePendingWrite({ studentId, ...write }),
      end: () => clearPendingWrite(studentId),
      keep: async (ledger) => {
        await utils.finance.studentLedger.cancel(key);
        // Every other list with this money reads it again when it is opened.
        await utils.finance.invalidate(undefined, { refetchType: "none" });
        await utils.students.invalidate(undefined, { refetchType: "none" });
        await utils.semesterOrganization.invalidate(undefined, { refetchType: "none" });
        utils.finance.studentLedger.setData(key, ledger);
        // Other screens read the same money in their own shape.
        void utils.finance.studentSummary.invalidate(key);
        // Whether an edition of the contract can go back depends on the money received since.
        void utils.finance.contractRestructureHistory.invalidate();
        // Ending an enrollment, and undoing it, change the situation beside the name.
        void utils.students.byId.invalidate({ id: studentId });
      },
      signedOut: isSignedOut,
      refusal: (error) => {
        const { data } = refusalSchema.safeParse(error);
        return data ? { conflict: data.data.code === "CONFLICT", text: data.message } : null;
      },
    }),
    [utils, key, studentId],
  );
  const saving = useLedgerSaving({
    server: query.data,
    transport,
    refetch: () => {
      void query.refetch();
      void utils.finance.payerOpenCharges.invalidate();
    },
    onLostFailure: (text) =>
      toastManager.add({
        title: copyPt.ledgerNotSaved,
        description: text,
        type: "error",
      }),
  });
  useInterruptedWrite({
    studentId,
    wasSaved: transport.wasSaved,
    refetch: () => void query.refetch(),
  });
  return {
    saving,
    today: query.data?.today ?? saoPauloDateOnly(new Date()),
    load: { failed: query.isError && !query.data, retry: () => void query.refetch() },
  };
}

/** The tab closed or the network dropped in the middle of a save: say whether it was saved. */
function useInterruptedWrite(input: {
  studentId: string;
  wasSaved: LedgerTransport["wasSaved"];
  refetch: () => void;
}): void {
  const { studentId } = input;
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    const pending = readPendingWrite(studentId);
    if (!pending) return;
    const tell = async (): Promise<void> => {
      const { wasSaved, refetch } = latest.current;
      const saved = await wasSaved(pending.commandId);
      // Another write of this page, or the same effect run twice, already answered for it.
      if (readPendingWrite(studentId)?.commandId !== pending.commandId) return;
      clearPendingWrite(studentId);
      if (saved) refetch();
      toastManager.add({
        title: formatMessage(
          saved ? copyPt.ledgerWasSaved : copyPt.ledgerWasNotSaved,
          pending.text,
        ),
        type: saved ? "success" : "warning",
      });
    };
    // Without an answer the note stays, and the next visit asks again.
    tell().catch(() => {});
  }, [studentId]);
}
