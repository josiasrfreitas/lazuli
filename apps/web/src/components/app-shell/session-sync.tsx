"use client";

import { useEffect, useSyncExternalStore } from "react";

import { authClient } from "~/lib/auth-client";
import { isSessionHeld, subscribeToSessionHold } from "~/lib/session-hold";
import { sessionRedirect } from "~/lib/session-sync";

/** Mounts Better Auth's cross-tab session listener on authenticated screens. */
export function SessionSync({ renderedEmail }: { renderedEmail: string }): null {
  const { data: session, isPending, error } = authClient.useSession();
  const held = useSyncExternalStore(subscribeToSessionHold, isSessionHeld, () => false);

  useEffect(() => {
    const destination = sessionRedirect({
      renderedEmail,
      currentEmail: session?.user.email ?? null,
      isPending,
      hasError: error !== null,
      held,
    });
    if (destination !== null) {
      // A full navigation also discards the previous account's client-side cache.
      globalThis.location.replace(destination);
    }
  }, [session, isPending, error, renderedEmail, held]);

  return null;
}
