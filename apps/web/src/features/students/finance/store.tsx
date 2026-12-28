"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import type { LedgerChange, LedgerFacts } from "@lazuli/domain/student-ledger";
import type { ContractTab } from "../profile/contract-editor-dialog";
import { lastSheetDraft } from "./sheet-draft";
import type { SheetDraft } from "./sheet-state";
import type { Ledger, LedgerExtras, LedgerSaving } from "./use-ledger-saving";

export type Target =
  | { kind: "home" }
  /** Nothing beside the list, which takes all of the room. */
  | { kind: "closed" }
  | { kind: "enrollment"; id: string }
  | { kind: "charge"; id: string; tab?: "edit" }
  | { kind: "add"; stageId?: string; book?: true; enrollmentId?: string }
  | { kind: "close"; id: string }
  | { kind: "class"; id: string }
  | { kind: "log" };
/** A part of the contract of an enrollment, open over the page to be changed. */
export type ContractTarget = { enrollmentId: string; tab: ContractTab };
export type SheetMode = "new" | "fix" | "renew";
export type SheetTarget = {
  mode: SheetMode;
  enrollmentId: string | null;
  /** A new contract for this enrollment, which is on record without one. */
  combine?: boolean;
  /** The list it was opened from, where closing it goes back to. */
  back?: string;
};

type Actions = {
  open: (target: Target) => void;
  toggle: (ids: readonly string[], on: boolean) => void;
  /** What left the list is no longer picked; the panel stays as it is for the others. */
  unpick: (ids: readonly string[]) => void;
};
/** The first read of the page. */
export type Load = { failed: boolean; retry: () => void };
type Store = Actions & {
  load: Load;
  studentName: string;
  /** What is saved, or already on its way; undefined while it loads. */
  ledger: Ledger | undefined;
  today: string;
  /** What the open panel would leave behind, shown in the list before anything is saved. */
  proposal: LedgerFacts | null;
  propose: (next: LedgerFacts | null) => void;
  target: Target;
  picked: readonly string[];
  /** It opens without touching the panel, where something may still be waiting to be saved. */
  contract: ContractTarget | null;
  openContract: (contract: ContractTarget | null) => void;
  sheet: SheetTarget | null;
  openSheet: (sheet: SheetTarget | null) => void;
  draft: SheetDraft | null;
  /** The sheet keeps and forgets its own; this shows here what became of it. */
  readDraft: () => void;
  saving: boolean;
  unsure: boolean;
  /** For what is not saved yet, or while a save is on its way. */
  locked: boolean;
  readOnly: boolean;
  /** Why the last save did not happen; what was typed is still there. */
  failure: LedgerSaving["failure"];
  dismiss: () => void;
  save: (
    next: LedgerFacts,
    done: { text: string; after?: (() => void) | undefined; extras?: LedgerExtras | undefined },
  ) => void;
  revert: (change: LedgerChange, all?: boolean) => void;
  /** Counts what was saved here, so forms start again from the new facts. */
  version: number;
};

const Context = createContext<Store | null>(null);
/** Never changes, so a line of the list redraws only when its own values do. */
const ActionsContext = createContext<Actions | null>(null);
export function useStore(): Store {
  const store = useContext(Context);
  if (!store) throw new Error("useStore requires the student finance provider");
  return store;
}
export function useActions(): Actions {
  const actions = useContext(ActionsContext);
  if (!actions) throw new Error("useActions requires the student finance provider");
  return actions;
}
/** For panels, which only exist once the ledger does. */
export function useLedger(): Ledger {
  const { ledger } = useStore();
  if (!ledger) throw new Error("useLedger requires a loaded ledger");
  return ledger;
}

const HOME: Target = { kind: "home" };

type Place = Pick<Store, "target" | "picked" | "contract" | "openContract" | "sheet" | "openSheet">;
/** What is open and what is picked; moving on leaves behind what was being done. */
function usePlace(start: Target, move: () => void): { actions: Actions; place: Place } {
  const [target, setTarget] = useState<Target>(start);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [contract, openContract] = useState<ContractTarget | null>(null);
  const actions = useMemo<Actions>(
    () => ({
      open: (next) => {
        move();
        setPicked([]);
        setTarget(next);
      },
      toggle: (ids, on) => {
        move();
        setPicked((now) => {
          const rest = now.filter((id) => !ids.includes(id));
          return on ? [...rest, ...ids] : rest;
        });
      },
      unpick: (ids) => setPicked((now) => now.filter((id) => !ids.includes(id))),
    }),
    [move],
  );
  const place = useMemo<Place>(
    () => ({
      target,
      picked,
      contract,
      openContract,
      sheet,
      openSheet: (next) => {
        move();
        setSheet(next);
      },
    }),
    [target, picked, contract, sheet, move],
  );
  return { actions, place };
}

type Writing = Pick<Store, "save" | "revert" | "version">;
function useWriting(send: LedgerSaving["send"], propose: Store["propose"]): Writing {
  const [version, setVersion] = useState(0);
  const landed = useCallback(
    (after?: () => void): void => {
      propose(null);
      setVersion((count) => count + 1);
      after?.();
    },
    [propose],
  );
  return useMemo<Writing>(
    () => ({
      save: (next, { text, after, extras }) =>
        send({ kind: "save", next, text, extras }, () => landed(after)),
      revert: (change, all = false) =>
        send({ kind: "revert", change, reach: all ? "SINCE" : "ONLY" }, () => landed()),
      version,
    }),
    [send, landed, version],
  );
}

export function StoreProvider({
  studentName,
  today,
  load,
  readOnly,
  start = HOME,
  saving: { ledger, saving, unsure, failure, send, dismiss, leave },
  children,
}: {
  studentName: string;
  today: string;
  load: Load;
  saving: LedgerSaving;
  readOnly: boolean;
  /** What is open first, for who comes for one charge only. */
  start?: Target;
  children: ReactNode;
}): ReactElement {
  const [proposal, propose] = useState<LedgerFacts | null>(null);
  const [, setReads] = useState(0);
  const readDraft = useCallback((): void => setReads((count) => count + 1), []);
  const draft = ledger ? lastSheetDraft(ledger.studentId) : null;

  const move = useCallback((): void => {
    // A late answer must not touch what the person went on to do.
    leave();
    propose(null);
    dismiss();
  }, [leave, dismiss]);
  const { actions, place } = usePlace(start, move);
  const writing = useWriting(send, propose);

  const value = useMemo<Store>(
    () => ({
      ...actions,
      ...place,
      ...writing,
      load,
      studentName,
      ledger,
      today,
      proposal,
      propose,
      draft,
      readDraft,
      saving,
      unsure,
      locked: saving || readOnly,
      readOnly,
      failure,
      dismiss,
    }),
    [
      actions,
      place,
      writing,
      load,
      studentName,
      ledger,
      today,
      proposal,
      draft,
      readDraft,
      saving,
      unsure,
      readOnly,
      failure,
      dismiss,
    ],
  );
  return (
    <ActionsContext.Provider value={actions}>
      <Context.Provider value={value}>{children}</Context.Provider>
    </ActionsContext.Provider>
  );
}

/** A form shows its result in the list while it is open, and takes it away when it closes. */
export function useProposal(next: LedgerFacts | null): void {
  const { propose, ledger } = useStore();
  const saved: LedgerFacts | undefined = ledger;
  const latest = useRef(next);
  // Whatever only rebuilt the charges is still quoted over the facts the server read.
  latest.current = next && { ...next, timelines: next.timelines ?? saved?.timelines };
  const signature = JSON.stringify(next);
  useEffect(() => {
    propose(latest.current);
  }, [signature, propose]);
  useEffect(() => () => propose(null), [propose]);
}

/** Ids for lines that do not exist yet: the same one on every keystroke, new after each save. */
export function useNewIds(): (index: number) => string {
  const { version } = useStore();
  const pool = useRef<{ version: number; ids: string[] }>({ version, ids: [] });
  if (pool.current.version !== version) pool.current = { version, ids: [] };
  return (index) => (pool.current.ids[index] ??= crypto.randomUUID());
}
