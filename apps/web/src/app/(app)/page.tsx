import copyPt from "../../i18n/pt";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { userAgent } from "next/server";
import type { ReactNode } from "react";

import { mayUseChatOnHome } from "@lazuli/api";
import { getStaffIdentity } from "@lazuli/auth/server";
import { createServiceLogger, requestIdFromHeaders, withCheckpoint } from "@lazuli/logging";
import { EmptyState } from "@lazuli/ui";

import { Landing } from "~/features/inicio/home/landing";
import { toDateOnlySaoPaulo } from "~/lib/format";

import { homeHrefFor } from "~/components/app-shell/nav-items";
import { experienceActivationHref } from "~/lib/staff-experience";
import { isAdministrativeRole } from "~/lib/access";

const logger = createServiceLogger("web");

export const metadata: Metadata = { title: copyPt.home };

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ entrada?: string }>;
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
    const { entrada } = await searchParams;
    const now = new Date();
    return (
      <Landing
        arriving={entrada === "1"}
        person={{
          mayUseChat: await mayUseChatOnHome(identity),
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
