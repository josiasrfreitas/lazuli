"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Button } from "@lazuli/ui";

/** The server refused the call before doing anything: only signing in again is missing. */
export function isSignedOut(error: object | null | undefined): boolean {
  return (
    error instanceof Error &&
    (error as Error & { data?: { code?: string } | null }).data?.code === "UNAUTHORIZED"
  );
}

/** Signing in happens in another tab, so the form being filled in stays as it is. */
export function SessionExpired({
  uncertain = false,
  onSignedIn,
}: {
  /** An earlier attempt has no known result yet. */
  uncertain?: boolean;
  onSignedIn: () => void;
}): ReactElement {
  return (
    <>
      <p role="alert">
        {uncertain ? copyPt.sessionExpiredUncertain : copyPt.sessionExpiredDraftKept}
      </p>
      <div className="flex flex-wrap gap-x-4">
        <Button
          nativeButton={false}
          size="inline"
          variant="link"
          render={<a href="/login" target="_blank" rel="noreferrer" />}
        >
          {copyPt.signInOtherTab}
        </Button>
        <Button type="button" size="inline" variant="link" onClick={onSignedIn}>
          {copyPt.alreadySignedIn}
        </Button>
      </div>
    </>
  );
}
