"use client";
import copyPt from "../../i18n/pt";
import type { ReactNode } from "react";

import { Button } from "@lazuli/ui";

import { useSignOut } from "~/lib/use-sign-out";

/** Lets signed-in staff leave an account that cannot access the product. */
export function SignOutButton(): ReactNode {
  const { pending, failed, signOut } = useSignOut();

  return (
    <div>
      <Button loading={pending} onClick={() => void signOut()} size="lg" variant="secondary">
        {copyPt.exitAccount}
      </Button>
      {failed && (
        <p className="mt-2 text-caption text-muted-foreground" role="alert">
          {copyPt.couldNotGetOutTryAgain}
        </p>
      )}
    </div>
  );
}
