"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  changesBetween,
  flipChange,
  rewindTo,
  type LedgerChange,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { ContinuityMoveInput, StudentLedger } from "@lazuli/validators";

export type Ledger = StudentLedger;
/** What a save does besides the money itself. */
export type LedgerExtras = {
  /** Sales of catalog books. No charge at all is a full scholarship, and says why. */
  books?: { stageId: string; chargeIds: string[]; scholarshipAgreement?: string }[];
  /** How the student goes on from the class they are in. */
  move?: ContinuityMoveInput;
  /** Asked only when the student's record has nobody. */
  payerId?: string;
};
export type LedgerWrite =
  | { kind: "save"; next: LedgerFacts; text: string; extras?: LedgerExtras | undefined }
  | { kind: "revert"; change: LedgerChange; reach: "ONLY" | "SINCE" };
type Address = { studentId: string; commandId: string; version: string };
/** What goes over the network; tests answer it late, out of order or not at all. */
export type LedgerTransport = {
  save: (
    input: Address &
      LedgerExtras & {
        text: string;
        enrollments: { put: LedgerFacts["enrollments"]; remove: string[] };
        charges: { put: LedgerFacts["charges"]; remove: string[] };
      },
  ) => Promise<Ledger>;
  revert: (input: Address & { changeId: string; reach: "ONLY" | "SINCE" }) => Promise<Ledger>;
  /** Puts the answer where the page reads from, and stops older reads from replacing it. */
  keep: (ledger: Ledger) => Promise<void>;
  isConflict: (error: unknown) => boolean;
};
export type SaveFailure = "failed" | "conflict";
export type LedgerSaving = {
  ledger: Ledger | undefined;
  saving: boolean;
  failure: SaveFailure | null;
  send: (write: LedgerWrite, landed: () => void) => void;
  dismiss: () => void;
  refresh: () => void;
  /** The person moved on: the answer updates the list and nothing else. */
  leave: () => void;
};

type Flight = { next: Ledger; shown: boolean };
/** Long enough for the button to finish saying that it is saving, short enough not to be felt. */
const SHOWN_MS = 240;

function sides<T extends { id: string }>(
  pairs: readonly { id: string; after: T | null }[],
): { put: T[]; remove: string[] } {
  return {
    put: pairs.flatMap(({ after }) => (after ? [after] : [])),
    remove: pairs.flatMap(({ id, after }) => (after ? [] : [id])),
  };
}
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * One write at a time. While it travels the list already shows its result; if it fails, everything
 * goes back to how the person left it.
 */
export function useLedgerSaving(input: {
  server: Ledger | undefined;
  transport: LedgerTransport;
  refetch: () => void;
  /** The person is somewhere else by now, so the failure cannot be told beside the button. */
  onLostFailure: (text: string) => void;
}): LedgerSaving {
  const { server, refetch } = input;
  const [landed, setLanded] = useState<Ledger | null>(null);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const current = useRef<{ left: boolean } | null>(null);
  const mounted = useRef(true);
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // The answer rules until the page reads the same version, so the old value never comes back.
  if (landed && server?.version === landed.version) setLanded(null);
  const settled = landed ?? server;
  const base = useRef(settled);
  base.current = settled;

  const send = useCallback((write: LedgerWrite, done: () => void): void => {
    const before = base.current;
    if (current.current || !before) return;
    const own = { left: false };
    current.current = own;
    setFailure(null);
    const next = resultOf(before, write);
    // Undoing has no panel of its own showing the result.
    setFlight({ next, shown: write.kind === "revert" });
    const { transport } = latest.current;
    const address = {
      studentId: before.studentId,
      commandId: crypto.randomUUID(),
      version: before.version,
    };
    const finish = async (): Promise<void> => {
      try {
        const [answer] = await Promise.all([
          request(transport, { before, write, address }),
          wait(SHOWN_MS),
        ]);
        await transport.keep(answer);
        if (!mounted.current) return;
        setLanded(answer);
        if (!own.left) done();
      } catch (error) {
        if (own.left || !mounted.current || write.kind === "revert")
          latest.current.onLostFailure(write.kind === "save" ? write.text : write.change.text);
        else setFailure(transport.isConflict(error) ? "conflict" : "failed");
      } finally {
        current.current = null;
        setFlight(null);
      }
    };
    void finish();
  }, []);
  const leave = useCallback((): void => {
    if (!current.current || current.current.left) return;
    current.current.left = true;
    setFlight((now) => now && { ...now, shown: true });
  }, []);
  const dismiss = useCallback((): void => setFailure(null), []);
  const refresh = useCallback((): void => {
    setLanded(null);
    refetch();
  }, [refetch]);
  return {
    // While the panel is still open its own proposal shows the result, in pencil.
    ledger: flight?.shown ? flight.next : settled,
    saving: flight !== null,
    failure,
    send,
    dismiss,
    refresh,
    leave,
  };
}

function resultOf(before: Ledger, write: LedgerWrite): Ledger {
  if (write.kind === "save")
    return {
      ...before,
      ...write.next,
      timelines: write.next.timelines ?? {},
      charges: write.next.charges.map((row) => ({ ...row, extended: row.extended ?? null })),
    };
  return write.reach === "SINCE"
    ? rewindTo(before, write.change.id)
    : flipChange(before, write.change.id);
}

function request(
  transport: LedgerTransport,
  { before, write, address }: { before: Ledger; write: LedgerWrite; address: Address },
): Promise<Ledger> {
  if (write.kind === "revert")
    return transport.revert({ ...address, changeId: write.change.id, reach: write.reach });
  const { charges, enrollments } = changesBetween(before, write.next);
  return transport.save({
    ...address,
    ...write.extras,
    text: write.text,
    charges: sides(charges),
    enrollments: sides(enrollments),
  });
}
