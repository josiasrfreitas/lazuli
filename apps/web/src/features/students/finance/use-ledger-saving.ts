"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { changesBetween, type LedgerChange, type LedgerFacts } from "@lazuli/domain/student-ledger";
import type {
  RevertStudentLedgerInput,
  SaveStudentLedgerInput,
  StudentLedger,
} from "@lazuli/validators";

import { alreadyDone } from "./already";

export type Ledger = StudentLedger;
/** What a save does besides the money itself. */
export type LedgerExtras = Pick<
  SaveStudentLedgerInput,
  | "discountReason"
  | "others"
  | "payments"
  | "refunds"
  | "undoneRefunds"
  | "risks"
  | "closing"
  | "sheet"
  | "books"
  | "sales"
  | "newPayer"
  | "payerIsAnother"
> & {
  /** Asked only when the student's record has nobody. */
  payerId?: string;
  /** Sent after the save, to the payment it is of. */
  proof?: { paymentId: string; file: File };
  /** Once it is recorded, even if the person is somewhere else by then. */
  saved?: () => void;
};
type Sent = Omit<LedgerExtras, "proof" | "saved">;
export type LedgerWrite =
  | { kind: "save"; next: LedgerFacts; text: string; extras?: LedgerExtras | undefined }
  | { kind: "revert"; change: LedgerChange; reach: "ONLY" | "SINCE" };
/** What goes over the network; tests answer it late, out of order or not at all. */
export type LedgerTransport = {
  save: (input: SaveStudentLedgerInput & Sent) => Promise<Ledger>;
  /** Not waited for: the money is recorded with or without it. */
  attach: (proof: NonNullable<LedgerExtras["proof"]>) => void;
  revert: (input: RevertStudentLedgerInput) => Promise<Ledger>;
  /** Whether a write without an answer was recorded; it waits for one still running. */
  wasSaved: (commandId: string) => Promise<boolean>;
  look: () => Promise<Ledger>;
  /** Puts the answer where the page reads from, and stops older reads from replacing it. */
  keep: (ledger: Ledger) => Promise<void>;
  /** What the server said about it, when it was the one to say no. */
  refusal: (error: object | null) => Refusal | null;
  /** Refused before anything, for lack of a session. */
  signedOut: (error: object | null) => boolean;
  /** Kept until the answer, for a page that dies before it. */
  begin: (write: { commandId: string; text: string }) => void;
  end: () => void;
};
type Refusal = {
  conflict: boolean;
  text: string;
  /** Somebody already did the same on another screen, so there is nothing left to save. */
  done?: true;
};
/** "failed" is only said after looking: nothing was recorded. */
export type SaveFailure = Refusal | "failed" | "signed-out";
export type LedgerSaving = {
  ledger: Ledger | undefined;
  saving: boolean;
  /** The write got no answer, and it is being found out whether it arrived. */
  unsure: boolean;
  failure: SaveFailure | null;
  send: (write: LedgerWrite, landed: () => void) => void;
  dismiss: () => void;
  /** The person moved on: the answer updates the list and nothing else. */
  leave: () => void;
};

type Flight = { next: Ledger | null; shown: boolean };
/** A write that got no answer goes again as the same one, so it is never recorded twice. */
type Unanswered = { signature: string; commandId: string };
/** Long enough for the button to finish saying that it is saving, short enough not to be felt. */
const SHOWN_MS = 240;
/** The request may still be on its way when its answer is lost, so once is not enough to say no. */
const LOOKS = 2;
const LOOK_MS = 700;
const LONGEST_MS = 10_000;

function sides<T extends { id: string }>(
  pairs: readonly { id: string; after: T | null }[],
): { put: T[]; remove: string[] } {
  return {
    put: pairs.flatMap(({ after }) => (after ? [after] : [])),
    remove: pairs.flatMap(({ id, after }) => (after ? [] : [id])),
  };
}
/** A refusal for what changed meanwhile, told over how the ledger is now. */
async function lookAgain(
  { look, keep }: LedgerTransport,
  { before, write, refusal }: { before: Ledger; write: LedgerWrite; refusal: Refusal },
): Promise<{ fresh: Ledger | null; refusal: Refusal }> {
  try {
    const fresh = await look();
    await keep(fresh);
    const text =
      write.kind === "save"
        ? alreadyDone({ before, next: write.next, refunds: write.extras?.refunds ?? [] }, fresh)
        : null;
    return { fresh, refusal: text ? { conflict: true, text, done: true } : refusal };
  } catch {
    // Without an answer the page reads it by itself, as soon as it can.
    return { fresh: null, refusal };
  }
}
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Asks until somebody answers. Null when the write did not arrive. */
async function findOut(
  { wasSaved, look }: LedgerTransport,
  commandId: string,
): Promise<Ledger | null> {
  let pause = LOOK_MS;
  for (let looks = 0; looks < LOOKS;) {
    try {
      if (await wasSaved(commandId)) return await look();
      looks += 1;
    } catch {
      // Still without a connection: that is no answer.
      pause = Math.min(pause * 2, LONGEST_MS);
    }
    if (looks < LOOKS) await wait(pause);
  }
  return null;
}

const commandFor = (signature: string, unanswered: Unanswered | null): string =>
  unanswered?.signature === signature ? unanswered.commandId : crypto.randomUUID();
type Sending = {
  transport: LedgerTransport;
  before: Ledger;
  write: LedgerWrite;
  commandId: string;
  onUnsure: () => void;
};
function post({ transport, before, write, commandId }: Sending): Promise<Ledger> {
  const address = { studentId: before.studentId, commandId, version: before.version };
  return write.kind === "save"
    ? transport.save({ ...address, ...saved(before, write), text: write.text })
    : transport.revert({ ...address, changeId: write.change.id, reach: write.reach });
}
async function answerOf(sending: Sending): Promise<Ledger> {
  const { transport, commandId, onUnsure } = sending;
  try {
    return await post(sending);
  } catch (error) {
    const failure = typeof error === "object" ? error : null;
    if (transport.refusal(failure) || transport.signedOut(failure)) throw error;
    onUnsure();
    const found = await findOut(transport, commandId);
    if (!found) throw error;
    return found;
  }
}

function afterSave(transport: LedgerTransport, write: LedgerWrite): void {
  if (write.kind !== "save") return;
  write.extras?.saved?.();
  if (write.extras?.proof) transport.attach(write.extras.proof);
}
const wordsOf = (write: LedgerWrite): string =>
  write.kind === "save" ? write.text : write.change.text;

type Refused = { refusal: Refusal | null; fresh: Ledger | null; failure: SaveFailure };
async function refusedBy(
  transport: LedgerTransport,
  { error, before, write }: { error: object | null; before: Ledger; write: LedgerWrite },
): Promise<Refused> {
  const refused = transport.refusal(error);
  // Read before it is said, so nobody answers over what is not there anymore.
  const again = refused?.conflict
    ? await lookAgain(transport, { before, write, refusal: refused })
    : null;
  const refusal = again?.refusal ?? refused;
  return {
    refusal,
    fresh: again?.fresh ?? null,
    failure: refusal ?? (transport.signedOut(error) ? "signed-out" : "failed"),
  };
}

type Landing = {
  land: (answer: Ledger) => void;
  fail: (refused: Refused) => void;
  end: () => void;
};
/** From the request to what the page shows about it. */
async function travel(sending: Sending, { land, fail, end }: Landing): Promise<void> {
  const { transport, before, write } = sending;
  try {
    const [answer] = await Promise.all([answerOf(sending), wait(SHOWN_MS)]);
    await transport.keep(answer);
    afterSave(transport, write);
    land(answer);
  } catch (error) {
    const thrown = typeof error === "object" ? error : null;
    fail(await refusedBy(transport, { error: thrown, before, write }));
  } finally {
    transport.end();
    end();
  }
}

function useMounted(): RefObject<boolean> {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
/** The answer rules until the page reads the same version, so the old value never comes back. */
function useSettled(server: Ledger | undefined): {
  settled: Ledger | undefined;
  base: RefObject<Ledger | undefined>;
  setLanded: (ledger: Ledger | null) => void;
} {
  const [landed, setLanded] = useState<Ledger | null>(null);
  if (landed && server?.version === landed.version) setLanded(null);
  const settled = landed ?? server;
  const base = useRef(settled);
  base.current = settled;
  return { settled, base, setLanded };
}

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
  const { settled, base, setLanded } = useSettled(input.server);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [unsure, setUnsure] = useState(false);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const current = useRef<{ left: boolean } | null>(null);
  const unanswered = useRef<Unanswered | null>(null);
  const mounted = useMounted();
  const latest = useRef(input);
  latest.current = input;

  const send = useCallback(
    (write: LedgerWrite, done: () => void): void => {
      const before = base.current;
      if (current.current || !before) return;
      const own = { left: false };
      current.current = own;
      setFailure(null);
      // What undoing leaves is only known from the server; the list never shows a guess.
      const next = write.kind === "save" ? resultOf(before, write.next) : null;
      setFlight({ next, shown: false });
      const { transport } = latest.current;
      const signature = JSON.stringify([before.version, write]);
      const commandId = commandFor(signature, unanswered.current);
      unanswered.current = null;
      if (write.kind === "save") transport.begin({ commandId, text: write.text });
      const onUnsure = (): void => {
        if (mounted.current) setUnsure(true);
      };
      const land = (answer: Ledger): void => {
        if (!mounted.current) return;
        setLanded(answer);
        if (!own.left) done();
      };
      const fail = ({ refusal, fresh, failure: why }: Refused): void => {
        if (!refusal) unanswered.current = { signature, commandId };
        if (own.left || !mounted.current || write.kind === "revert")
          latest.current.onLostFailure(refusal?.text ?? wordsOf(write));
        else setFailure(why);
        if (!refusal?.conflict) return;
        setLanded(fresh);
        latest.current.refetch();
      };
      const end = (): void => {
        current.current = null;
        setFlight(null);
        setUnsure(false);
      };
      void travel({ transport, before, write, commandId, onUnsure }, { land, fail, end });
    },
    [base, mounted, setLanded],
  );
  const leave = useCallback((): void => {
    if (!current.current || current.current.left) return;
    current.current.left = true;
    setFlight((now) => now && { ...now, shown: true });
  }, []);
  const dismiss = useCallback((): void => setFailure(null), []);
  return {
    // While the panel is still open its own proposal shows the result, in pencil.
    ledger: flight?.shown && flight.next ? flight.next : settled,
    saving: flight !== null,
    unsure,
    failure,
    send,
    dismiss,
    leave,
  };
}

function resultOf(before: Ledger, next: LedgerFacts): Ledger {
  return {
    ...before,
    ...next,
    timelines: next.timelines ?? {},
    charges: next.charges.map((row) => ({ ...row, extended: row.extended ?? null })),
  };
}

function saved(
  before: Ledger,
  { next, extras }: Extract<LedgerWrite, { kind: "save" }>,
): Pick<SaveStudentLedgerInput, "charges" | "enrollments"> & Sent {
  const { charges, enrollments } = resultOf(before, next);
  const change = changesBetween(before, { charges, enrollments });
  const { proof: _later, saved: _then, ...sent } = extras ?? {};
  return {
    ...sent,
    charges: sides(change.charges) as SaveStudentLedgerInput["charges"],
    enrollments: sides(change.enrollments),
  };
}
