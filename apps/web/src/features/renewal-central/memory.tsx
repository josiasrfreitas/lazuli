"use client";

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";

import type { NoteDraft } from "@lazuli/ui";

type Memory = {
  positions: Map<string, number>;
  /** The link that opened the page on screen, to give the focus back on the way out. */
  opened: { current: string | null };
  /** Notes being written, by owner, and unsaved changes by note: leaving a page loses nothing. */
  drafts: Map<string, NoteDraft>;
  edits: Map<string, NoteDraft>;
};
const MemoryContext = createContext<Memory | null>(null);

type Chosen = {
  ids: ReadonlyMap<string, readonly string[]>;
  set: (key: string, ids: readonly string[]) => void;
};
const ChosenContext = createContext<Chosen | null>(null);
const NONE: readonly string[] = [];

/** What outlives each of the three pages. The address keeps the rest. */
export function CentralMemory({ children }: { children: ReactNode }): ReactElement {
  const memory = useMemo<Memory>(
    () => ({
      positions: new Map<string, number>(),
      opened: { current: null },
      drafts: new Map<string, NoteDraft>(),
      edits: new Map<string, NoteDraft>(),
    }),
    [],
  );
  const [ids, setIds] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const chosen = useMemo<Chosen>(
    () => ({ ids, set: (key, next) => setIds((all) => new Map(all).set(key, next)) }),
    [ids],
  );
  return (
    <MemoryContext.Provider value={memory}>
      <ChosenContext.Provider value={chosen}>{children}</ChosenContext.Provider>
    </MemoryContext.Provider>
  );
}

/** Who is picked in a room or in the school. It outlives the page and survives a refresh of data. */
export function useChosen(key: string): [readonly string[], (ids: readonly string[]) => void] {
  const chosen = useContext(ChosenContext);
  if (!chosen) throw new Error("useChosen needs CentralMemory");
  return [chosen.ids.get(key) ?? NONE, (ids) => chosen.set(key, ids)];
}

export function useMemory(): Memory {
  const memory = useContext(MemoryContext);
  if (!memory) throw new Error("useMemory needs CentralMemory");
  return memory;
}

/** The position of a list outlives its page: coming back lands where it was. */
export function useKeptScroll(
  box: RefObject<HTMLElement | null>,
  { id, ready }: { id: string; ready: boolean },
): () => void {
  const { positions } = useMemory();
  useLayoutEffect(() => {
    if (box.current && ready) box.current.scrollTop = positions.get(id) ?? 0;
  }, [box, id, positions, ready]);
  return () => {
    if (box.current && ready) positions.set(id, box.current.scrollTop);
  };
}

/** Coming back, the focus returns to who was opened; arriving, it goes to the title. */
export function useFocusOnArrival(
  page: RefObject<HTMLElement | null>,
  { id, ready }: { id: string; ready: boolean },
): void {
  const { opened } = useMemory();
  const arrived = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || arrived.current === id) return;
    arrived.current = id;
    const from = opened.current;
    const target =
      (from && page.current?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(from)}"]`)) ||
      page.current?.querySelector<HTMLElement>("h1");
    target?.focus({ preventScroll: true });
  }, [id, opened, page, ready]);
}
