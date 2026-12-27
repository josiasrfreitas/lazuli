"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { authClient } from "~/lib/auth-client";
import { isSessionHeld, subscribeToSessionHold } from "~/lib/session-hold";
import { sessionRedirect } from "~/lib/session-sync";
import { announceAccount, onOtherAccount } from "~/lib/tab-account";
import { claimTypedDrafts, clearTypedDrafts } from "~/lib/typed-drafts";

/** The drafts go first: they are not of who comes next, and they would hold the page open. */
function leaveForOtherAccount(): void {
  clearTypedDrafts();
  globalThis.location.replace("/");
}

/** Mounts Better Auth's cross-tab session listener on authenticated screens. */
export function SessionSync({
  personId,
  renderedEmail,
}: {
  personId: string;
  renderedEmail: string;
}): null {
  // While rendering, because the page beside it reads its drafts on its first render.
  useState(() => claimTypedDrafts(personId));
  const { data: session, isPending, error, refetch } = authClient.useSession();
  const held = useSyncExternalStore(subscribeToSessionHold, isSessionHeld, () => false);
  const wasHeld = useRef(false);

  useEffect(() => {
    announceAccount(personId);
    return onOtherAccount(personId, leaveForOtherAccount);
  }, [personId]);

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
        else if (data) leaveForOtherAccount();
        else globalThis.location.replace("/login");
      });
      return;
    }
    // A full navigation also discards the previous account's client-side cache.
    if (destination === "/") leaveForOtherAccount();
    else if (destination !== null) globalThis.location.replace(destination);
  }, [session, isPending, error, renderedEmail, held, refetch]);

  return null;
}
