import { useEffect } from "react";

let holding = 0;
const listeners = new Set<() => void>();

function change(by: number): void {
  holding += by;
  for (const listener of listeners) listener();
}

/** Keeps an expired session from leaving the page while there is unsaved work to sign in for. */
export function useSessionHold(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    change(1);
    return () => change(-1);
  }, [active]);
}

export function subscribeToSessionHold(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const isSessionHeld = (): boolean => holding > 0;
