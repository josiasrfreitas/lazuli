import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { userAgent } from "next/server";
import { cache, type ReactNode } from "react";
import type { Metadata } from "next";

import { auth, getStaffIdentity } from "@lazuli/auth/server";
import { createServiceLogger, requestIdFromHeaders, withCheckpoint } from "@lazuli/logging";

import { AppShell } from "~/components/app-shell/app-shell";
import { signInHref } from "~/lib/sign-in-return";

const logger = createServiceLogger("web");

/**
 * The authenticated surface of the product. Every route inside this group is
 * checked on the server before it renders.
 *
 * The guard resolves the full staff identity, not just the session: a session
 * outlives being disabled or losing an enabled role, and such a person must
 * land on `/403` (where they can sign out) instead of rendering the app.
 * Sending them to `/login` would loop, because that page bounces anyone with a
 * session back here.
 *
 * The proxy only supplies the requested URL for experience changes. Session
 * and role guards live next to the routes; the API enforces its own permissions.
 */
/** One identity lookup per request, shared by the layout and its metadata. */
const currentIdentity = cache(async () => {
  const requestHeaders = await headers();
  return withCheckpoint(logger.child({ request_id: requestIdFromHeaders(requestHeaders) }), {
    checkpoint: "app_layout_identity",
    action: () => getStaffIdentity({ headers: requestHeaders }),
  });
});

const TEACHER_ICONS: Metadata["icons"] = {
  icon: [
    {
      url: "/brand/lazuli-favicon-teacher-mono-green.svg",
      type: "image/svg+xml",
      media: "(prefers-color-scheme: light)",
    },
    {
      url: "/brand/lazuli-favicon-teacher-mono-white.svg",
      type: "image/svg+xml",
      media: "(prefers-color-scheme: dark)",
    },
  ],
};

/** Teachers get the owl wearing the "P" medal in the browser tab. */
export async function generateMetadata(): Promise<Metadata> {
  const identity = await currentIdentity();
  return identity?.role === "TEACHER" ? { icons: TEACHER_ICONS } : {};
}

export default async function AppLayout({ children }: { children: ReactNode }): Promise<ReactNode> {
  const requestHeaders = await headers();
  const identity = await currentIdentity();

  if (identity === null) {
    const session = await auth.getSession({ headers: requestHeaders });
    redirect(session === null ? signInHref(requestHeaders.get("x-lazuli-page-url")) : "/403");
  }

  return (
    <AppShell
      identity={identity}
      isMobileDevice={userAgent({ headers: requestHeaders }).device.type === "mobile"}
    >
      {children}
    </AppShell>
  );
}
