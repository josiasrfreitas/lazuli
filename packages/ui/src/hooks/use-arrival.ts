"use client";

import { useState } from "react";

import { skeletonsOnScreen } from "../lib/skeleton-clock";

/**
 * Class for the value that replaces a loading block: a short fade while it arrives, nothing when
 * the data was already there (a tab reopened from cache). Put it on the value, never on the card,
 * title or label around it.
 */
export function useArrival(ready: boolean): string | undefined {
  // A section may mount with its data in hand while the fallback it replaces is still on screen.
  const [waited, setWaited] = useState(() => !ready || skeletonsOnScreen());
  if (!ready && !waited) setWaited(true);
  return ready && waited ? "lz-arrive" : undefined;
}
