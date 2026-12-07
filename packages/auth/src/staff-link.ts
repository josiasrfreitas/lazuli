import { reportError } from "@lazuli/logging";

import { evaluateStaffAccess, type StaffAccessUser } from "./staff-access.js";

export type StaffLinkOperation = "magic-link" | "password-reset";

class StaffLinkRoleError extends Error {
  override name = "StaffLinkRoleError";
}

function canReceiveStaffLink(user: StaffAccessUser): boolean {
  const access = evaluateStaffAccess(user);
  if (!access.allowed && access.reason === "ROLE_NOT_ENABLED") {
    throw new StaffLinkRoleError("ROLE_NOT_ENABLED");
  }
  return access.allowed;
}

export async function sendStaffLink(
  user: StaffAccessUser | null,
  { operation, deliver }: { operation: StaffLinkOperation; deliver: () => Promise<void> },
): Promise<void> {
  if (!user) return;
  try {
    if (!canReceiveStaffLink(user)) return;
  } catch (error) {
    if (!(error instanceof StaffLinkRoleError)) throw error;
    // Keep account configuration out of the public login response.
    reportError(error, { service: "web", operation, role: user.role });
    return;
  }
  await deliver();
}
