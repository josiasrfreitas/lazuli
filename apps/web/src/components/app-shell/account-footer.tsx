"use client";
import copyPt from "../../i18n/pt";
import { LogOut } from "lucide-react";
import type { ReactNode } from "react";

import type { StaffIdentity, StaffRole } from "@lazuli/auth/server";
import { Button } from "@lazuli/ui";
import { AccountMenu } from "./account-menu";

import { useSignOut } from "~/lib/use-sign-out";

const ROLE_LABELS: Record<StaffRole, string> = {
  SYSTEM_ADMIN: copyPt.systemAdministration,
  ADMIN: copyPt.administration,
  // Provisional: the profile cannot sign in yet and its name awaits the owner's confirmation.
  COORDINATOR: copyPt.administration,
  SECRETARY: copyPt.schoolOffice,
  TEACHER: copyPt.teacher,
  FINANCE: copyPt.finance,
};

export function AccountFooter({ identity }: { identity: StaffIdentity }): ReactNode {
  const { pending, failed, signOut } = useSignOut();

  return (
    <footer className="border-t border-navigation-border px-1.75 py-4">
      <div className="flex items-center gap-2">
        <AccountMenu identity={identity} />
        <div className="flex min-w-0 flex-1 items-center gap-1 sm:opacity-0 sm:transition-opacity sm:duration-200 sm:group-hover/sidebar:opacity-100 sm:group-has-[:focus-visible]/sidebar:opacity-100 sm:group-has-[[data-popup-open]]/sidebar:opacity-100 motion-reduce:transition-none">
          <div className="min-w-0 flex-1">
            <p
              className="truncate text-caption font-semibold text-navigation-foreground"
              title={identity.name}
            >
              {identity.name}
            </p>
            <p
              className="truncate text-micro text-navigation-muted"
              title={ROLE_LABELS[identity.role]}
            >
              {ROLE_LABELS[identity.role]}
            </p>
          </div>
          <Button
            aria-label={copyPt.signOut}
            title={copyPt.signOut}
            loading={pending}
            onClick={() => void signOut()}
            size="icon-compact-responsive"
            variant="ghost"
          >
            <LogOut aria-hidden="true" />
          </Button>
        </div>
      </div>
      {failed && (
        <p className="mt-2 text-caption text-navigation-foreground" role="alert">
          {copyPt.couldNotGetOutTryAgain}
        </p>
      )}
    </footer>
  );
}
