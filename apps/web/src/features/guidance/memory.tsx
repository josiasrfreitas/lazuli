"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  EMPTY_GUIDANCE_MEMORY,
  GUIDE_PARAM,
  RESTORE_HINTS_REQUEST,
  dismissHint,
  guidanceStorageKey,
  markTourSeen,
  parseGuidanceMemory,
  restoreHints,
  withoutGuideRequest,
  type GuidanceMemory,
} from "./model";

type Guidance = {
  /** False until browser storage is read; hints stay hidden meanwhile to avoid flashing. */
  loaded: boolean;
  memory: GuidanceMemory;
  markTourSeen: (id: string) => void;
  dismissHint: (id: string) => void;
};

const GuidanceContext = createContext<Guidance>({
  loaded: false,
  memory: EMPTY_GUIDANCE_MEMORY,
  markTourSeen: () => {},
  dismissHint: () => {},
});

function readMemory(key: string): GuidanceMemory {
  try {
    return parseGuidanceMemory(localStorage.getItem(key));
  } catch {
    return EMPTY_GUIDANCE_MEMORY;
  }
}

function writeMemory(key: string, memory: GuidanceMemory): void {
  try {
    localStorage.setItem(key, JSON.stringify(memory));
  } catch {
    // Guidance still works for this visit when browser storage is unavailable.
  }
}

/** Per-user guidance memory, kept in this browser only. */
export function GuidanceProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}): ReactElement {
  const key = guidanceStorageKey(userId);
  const [state, setState] = useState<{ loaded: boolean; memory: GuidanceMemory }>({
    loaded: false,
    memory: EMPTY_GUIDANCE_MEMORY,
  });
  useEffect(() => {
    setState({ loaded: true, memory: readMemory(key) });
    function sync(event: StorageEvent): void {
      if (event.key === key)
        setState({ loaded: true, memory: parseGuidanceMemory(event.newValue) });
    }
    globalThis.addEventListener("storage", sync);
    return () => globalThis.removeEventListener("storage", sync);
  }, [key]);
  const update = useCallback(
    (change: (memory: GuidanceMemory) => GuidanceMemory) =>
      setState((current) => {
        const memory = change(current.memory);
        if (memory !== current.memory) writeMemory(key, memory);
        return { loaded: current.loaded, memory };
      }),
    [key],
  );
  const restore = useCallback(() => update(restoreHints), [update]);
  useRestoreHintsRequest(state.loaded, restore);
  const value = useMemo(
    () => ({
      ...state,
      markTourSeen: (id: string) => update((memory) => markTourSeen(memory, id)),
      dismissHint: (id: string) => update((memory) => dismissHint(memory, id)),
    }),
    [state, update],
  );
  return <GuidanceContext.Provider value={value}>{children}</GuidanceContext.Provider>;
}

export function useGuidance(): Guidance {
  return useContext(GuidanceContext);
}

/** Reads and clears a `?guia=` request addressed to `request`. */
export function useGuideRequest(request: string): { requested: boolean; consume: () => void } {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const requested = searchParams.get(GUIDE_PARAM) === request;
  const consume = useCallback(() => {
    router.replace(withoutGuideRequest(pathname, searchParams.toString()), { scroll: false });
  }, [pathname, router, searchParams]);
  return { requested, consume };
}

function useRestoreHintsRequest(loaded: boolean, restore: () => void): void {
  const { requested, consume } = useGuideRequest(RESTORE_HINTS_REQUEST);
  useEffect(() => {
    if (!loaded || !requested) return;
    restore();
    consume();
  }, [consume, loaded, requested, restore]);
}
