/**
 * Better Auth config, session helpers, role/session typing (§2.1).
 * Server-side wiring only (GRE-15). Login/sign-out UI → GRE-58 (P01, D-0036).
 */

export const AUTH_PACKAGE = "@lazuli/auth" as const;

export { createAuth } from "./auth.js";
export type { AuthInstance, CreateAuthInput, StaffSession } from "./auth.js";
export { createAuthOptions, THIRTY_DAY_SESSION_SECONDS } from "./auth-options.js";
export { createMagicLinkSender } from "./email.js";
export { getAuthEnvironment } from "./env.js";
export type { AuthEnvironment } from "./env.js";
export type { AuthOptionsInput, MagicLinkDelivery, MagicLinkSender } from "./auth-options.js";
export {
  ADMINISTRATIVE_ROLES,
  CAPABILITIES,
  hasCapabilities,
  hasCapability,
  isAdministrativeRole,
  ROLE_CAPABILITIES,
} from "./capabilities.js";
export type { Capability } from "./capabilities.js";
export {
  availableStaffRoles,
  staffRoleFromHeaders,
  STAFF_ROLE_COOKIE,
  evaluateStaffAccess,
  isStaffAccessDeniedCode,
  resolveStaffIdentity,
  STAFF_ACCESS_DENIED_CODE,
  STAFF_ACCESS_DENIED_MESSAGE,
} from "./staff-access.js";
export type {
  StaffAccessAllowed,
  StaffAccessDenied,
  StaffAccessDeniedReason,
  StaffAccessResult,
  StaffAccessUser,
  StaffIdentity,
  StaffRole,
} from "./staff-access.js";
