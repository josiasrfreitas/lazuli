"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { authClient } from "~/lib/auth-client";
import { isSessionHeld, subscribeToSessionHold } from "~/lib/session-hold";
import { sessionRedirect } from "~/lib/session-sync";

/** Mounts Better Auth's cross-tab session listener on authenticated screens. */
export function SessionSync({ renderedEmail }: { renderedEmail: string }): null {
  const { data: session, isPending, error, refetch } = authClient.useSession();
  const held = useSyncExternalStore(subscribeToSessionHold, isSessionHeld, () => false);
  const wasHeld = useRef(false);

  useEffect(() => {
    const destination = sessionRedirect({
      renderedEmail,
      currentEmail: session?.user.email ?? null,
      isPending,
      hasError: error !== null,
      held,
    });
    if (held) wasHeld.current = true;
    else if (wasHeld.current && destination === "/login") {
      // The login may have happened in another tab meanwhile: ask before believing the old answer.
      wasHeld.current = false;
      void authClient.getSession().then(async ({ data, error: failure }) => {
        if (failure) return;
        if (data?.user.email === renderedEmail) await refetch();
        else globalThis.location.replace(data ? "/" : "/login");
      });
      return;
    }
    if (destination !== null) {
      // A full navigation also discards the previous account's client-side cache.
      globalThis.location.replace(destination);
    }
  }, [session, isPending, error, renderedEmail, held, refetch]);

  return null;
}
