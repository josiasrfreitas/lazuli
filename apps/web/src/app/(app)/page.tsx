import copyPt from "../../i18n/pt";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { userAgent } from "next/server";
import type { ReactNode } from "react";

import { getStaffIdentity } from "@lazuli/auth/server";
import { createServiceLogger, requestIdFromHeaders, withCheckpoint } from "@lazuli/logging";
import { EmptyState } from "@lazuli/ui";

import { Landing } from "~/features/inicio/home/landing";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { AdminHome, type InitialDashboardData } from "~/features/admin-home/home";

import { homeHrefFor } from "~/components/app-shell/nav-items";
import { experienceActivationHref } from "~/lib/staff-experience";
import { createPageCaller } from "~/lib/page-caller";
import { hasCapability, isAdministrativeRole } from "~/lib/access";
import type { StaffRole } from "@lazuli/auth/roles";

const logger = createServiceLogger("web");

export const metadata: Metadata = { title: copyPt.home };

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ entrada?: string; painel?: string }>;
}): Promise<ReactNode> {
  const requestHeaders = await headers();
  const requestLogger = logger.child({
    request_id: requestIdFromHeaders(requestHeaders),
    route: "/",
  });
  const identity = await withCheckpoint(requestLogger, {
    checkpoint: "staff_identity",
    action: () => getStaffIdentity({ headers: requestHeaders }),
  });

  if (identity === null) {
    // The (app) layout guard already redirects; this only satisfies the type.
    redirect("/login");
  }

  if (
    userAgent({ headers: requestHeaders }).device.type === "mobile" &&
    identity.roles?.includes("TEACHER") &&
    identity.role !== "TEACHER"
  ) {
    redirect(experienceActivationHref("TEACHER", "/professor"));
  }

  if (isAdministrativeRole(identity.role)) {
    const params = await searchParams;
    if (params.painel !== "1") {
      const now = new Date();
      return (
        <Landing
          arriving={params.entrada === "1"}
          person={{
            personId: identity.id,
            role: identity.role,
            name: identity.name,
            today: toDateOnlySaoPaulo(now),
            todayLabel: now.toLocaleDateString("pt-BR", {
              weekday: "long",
              day: "numeric",
              month: "long",
              timeZone: "America/Sao_Paulo",
            }),
          }}
        />
      );
    }
    const initial = await loadDashboardInitialData(identity, requestLogger);
    return (
      <AdminHome
        name={identity.name}
        canViewFinance={hasCapability(identity.role, "revenue-totals")}
        arriving={params.entrada === "1"}
        initial={initial}
      />
    );
  }

  const home = homeHrefFor(identity.role);

  if (home !== null) {
    redirect(home);
  }

  return (
    <div className="flex h-full items-center justify-center p-8">
      <EmptyState
        description={copyPt.yourProfileAreaEntersANextVersion}
        title={copyPt.nothingHereYet}
      />
    </div>
  );
}

/** Requests only what the profile may read: the others would be refused. */
async function loadDashboardInitialData(
  identity: { email: string; role: StaffRole },
  requestLogger: ReturnType<typeof createServiceLogger>,
): Promise<InitialDashboardData> {
  const caller = await createPageCaller(identity.email);
  const started = performance.now();
  const loaded = <T,>(request: Promise<T>): Promise<{ data: T; updatedAt: number } | undefined> =>
    request.then(
      (data) => ({ data, updatedAt: Date.now() }),
      (): undefined => undefined,
    );
  const revenue = hasCapability(identity.role, "revenue-totals");
  const lessons = hasCapability(identity.role, "teacher-performance");
  const [home, business, pendingLessons] = await Promise.all([
    loaded(caller.dashboard.home()),
    revenue ? loaded(caller.dashboard.business()) : undefined,
    lessons ? loaded(caller.dashboard.pendingLessonSummaries()) : undefined,
  ]);
  const expectedCount = 1 + Number(revenue) + Number(lessons);
  const loadedCount =
    Number(Boolean(home)) + Number(Boolean(business)) + Number(Boolean(pendingLessons));
  requestLogger[loadedCount === expectedCount ? "info" : "warn"](
    {
      checkpoint: "initial_data",
      duration_ms: Math.round(performance.now() - started),
      loaded_count: loadedCount,
      expected_count: expectedCount,
      status: loadedCount === expectedCount ? "ok" : "partial",
    },
    copyPt.dashboardInitialDataSet,
  );
  return {
    ...(home ? { home } : {}),
    ...(business ? { business } : {}),
    ...(pendingLessons ? { pendingLessons } : {}),
  };
}
