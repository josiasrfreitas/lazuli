import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getStaffIdentity, type StaffIdentity, type StaffRole } from "@lazuli/auth/server";
import { createServiceLogger, requestIdFromHeaders, withCheckpoint } from "@lazuli/logging";
import { rolesFor, type Access } from "./access";
import { PAGE_ACCESS, type GuardedPage } from "./page-access";
import { signInHref } from "./sign-in-return";
import { experienceActivationHref, experienceHome } from "./staff-experience";

const logger = createServiceLogger("web");

/**
 * Guards a page by the profiles its {@link PAGE_ACCESS} entry admits, for use inside the `(app)` route group
 * where a session is already guaranteed. The same rule filters the navigation and the command
 * palette, so a member never sees a link to a page that sends them to `/403`.
 */
export async function requirePageAccess(page: GuardedPage): Promise<StaffIdentity> {
  return requireAccess(PAGE_ACCESS[page]);
}

async function requireAccess(access: Access): Promise<StaffIdentity> {
  return requireRole(rolesFor(access));
}

/**
 * Shared pages keep the current experience. A page requiring another available
 * role activates it before mounting; a member without that role sees `/403`.
 */
async function requireRole(allowed: readonly StaffRole[]): Promise<StaffIdentity> {
  const requestHeaders = await headers();
  const identity = await withCheckpoint(
    logger.child({
      request_id: requestIdFromHeaders(requestHeaders),
    }),
    { checkpoint: "staff_identity", action: () => getStaffIdentity({ headers: requestHeaders }) },
  );

  if (identity === null) {
    redirect(signInHref(requestHeaders.get("x-lazuli-page-url")));
  }

  const roles = identity.roles ?? [identity.role];
  const role = allowed.includes(identity.role)
    ? identity.role
    : allowed.find((candidate) => roles.includes(candidate));
  if (!role) redirect("/403");

  if (role !== identity.role)
    redirect(
      experienceActivationHref(
        role,
        requestHeaders.get("x-lazuli-page-url") ?? experienceHome(role),
      ),
    );

  return identity;
}
