import type { ReactNode } from "react";

import type { StaffIdentity } from "@lazuli/auth/server";

import { CommandPalette } from "~/features/command-palette/command-palette";

import { formatLongDateSaoPaulo } from "~/lib/format";

import { AppBreadcrumb } from "./app-breadcrumb";
import { AdminMobileNotice } from "./admin-mobile-notice";
import { MobileNavigation } from "./mobile-navigation";
import { Sidebar } from "./sidebar";
import styles from "./app-shell.module.css";
import { ThemeToggle } from "./theme-toggle";
import { SessionSync } from "./session-sync";
import { AccountMenu } from "./account-menu";
import { AdminRail } from "./admin-rail";
import { AreaAttribute } from "./area-attribute";
import { TeacherNavigation } from "~/features/teacher-workspace/navigation";
import { AssessmentUploadProvider } from "~/features/assessment-files/queue-provider";

/**
 * Frame of the authenticated product, rendered by the `(app)` layout so every vertical inherits
 * it. The teacher area keeps its collapsible sidebar; every other role gets the labelled
 * administrative rail. Both frames have viewport height: the document never scrolls and `main`
 * scrolls inside until a screen adopts `PageFrame`.
 */
export function AppShell({
  children,
  identity,
  isMobileDevice,
}: {
  children: ReactNode;
  identity: StaffIdentity;
  isMobileDevice: boolean;
}): ReactNode {
  if (identity.role !== "TEACHER")
    return (
      <AdminShell identity={identity} isMobileDevice={isMobileDevice}>
        {children}
      </AdminShell>
    );
  return (
    <div className={`${styles.shell} flex h-svh bg-background text-foreground`}>
      <SessionSync renderedEmail={identity.email} />
      <AreaAttribute area="teacher" />
      <Sidebar identity={identity} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AssessmentUploadProvider userId={identity.id} email={identity.email}>
          <TopBar identity={identity} />
          <main className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto">{children}</main>
          <TeacherNavigation />
        </AssessmentUploadProvider>
      </div>
    </div>
  );
}

function AdminShell({
  children,
  identity,
  isMobileDevice,
}: {
  children: ReactNode;
  identity: StaffIdentity;
  isMobileDevice: boolean;
}): ReactNode {
  return (
    <div className="flex h-svh overflow-hidden bg-background text-foreground">
      <SessionSync renderedEmail={identity.email} />
      {(identity.role === "ADMIN" || identity.role === "SYSTEM_ADMIN") && (
        <AdminMobileNotice key={identity.id} userId={identity.id} isMobileDevice={isMobileDevice} />
      )}
      <AdminRail identity={identity} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AssessmentUploadProvider userId={identity.id} email={identity.email}>
          <AdminTopBar identity={identity} />
          <main className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto">{children}</main>
        </AssessmentUploadProvider>
      </div>
    </div>
  );
}

/* Compact administrative top bar: trail, search, working date and theme. The account lives on
 * the rail's brand row and returns here only below lg, where the rail gives way to the menu.
 * The `(app)` layout reads request headers, so this renders per request and the date is the
 * secretary's current working day, not a build-time value. */
function AdminTopBar({ identity }: { identity: StaffIdentity }): ReactNode {
  return (
    <header
      data-top-bar=""
      className="flex h-12 shrink-0 items-center gap-3 bg-navigation-bar px-3 text-foreground sm:gap-4 sm:px-6"
    >
      <MobileNavigation identity={identity} hiddenFrom="lg" />
      <AppBreadcrumb role={identity.role} />
      <div className="ml-auto flex shrink-0 items-center gap-3">
        <CommandPalette role={identity.role} />
        <p className="hidden text-caption text-muted-foreground sm:block">
          {formatLongDateSaoPaulo(new Date())}
        </p>
        <ThemeToggle />
        <div className="lg:hidden">
          <AccountMenu identity={identity} />
        </div>
      </div>
    </header>
  );
}

/* The teacher bar is unchanged by the administrative redesign. */
function TopBar({ identity }: { identity: StaffIdentity }): ReactNode {
  return (
    <header
      data-top-bar=""
      className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-navigation-bar text-foreground px-2 sm:px-4"
    >
      <MobileNavigation identity={identity} />
      <AppBreadcrumb role={identity.role} />
      <div className="ml-auto flex min-w-0 items-center gap-1">
        <CommandPalette role={identity.role} />
        <ThemeToggle />
        <AccountMenu identity={identity} />
      </div>
    </header>
  );
}
