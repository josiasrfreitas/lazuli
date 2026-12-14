import {
  ADMINISTRATIVE_ROLES,
  CAPABILITIES,
  hasCapabilities,
  isAdministrativeRole,
  type Capability,
} from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

/**
 * Who may open a screen or see a part of one, derived from `@lazuli/auth/capabilities`, the map
 * the API enforces. Pages, navigation, the command palette and components ask through this module
 * instead of listing roles by hand.
 *
 * `capabilities` admits every administrative profile that holds all of them (an empty list admits
 * every administrative profile); `null` closes the screen to the administrative area. `teacher`
 * also admits the teaching profile, whose own scope the API enforces.
 */
export type Access = {
  readonly capabilities: readonly Capability[] | null;
  readonly teacher?: true;
  readonly systemAdminOnly?: true;
};

/** Every administrative profile. */
export const ADMINISTRATIVE: Access = { capabilities: [] };
/** Every administrative profile and the teaching profile. */
export const ADMINISTRATIVE_AND_TEACHER: Access = { capabilities: [], teacher: true };
/** Developer laboratories stay closed even to administrators holding every capability. */
export const SYSTEM_ADMIN_ONLY: Access = { capabilities: null, systemAdminOnly: true };
/** Only the teaching profile. */
export const TEACHER_ONLY: Access = { capabilities: null, teacher: true };
/**
 * Profiles holding every capability: the whole activity log, as `activity.list` decides it.
 * Today that is SYSTEM_ADMIN and ADMIN.
 */
export const EVERY_CAPABILITY: Access = { capabilities: CAPABILITIES };

/** Administrative profiles holding every listed capability. */
export function requires(...capabilities: Capability[]): Access {
  return { capabilities };
}

/** Whether `role` may open what `access` guards. */
export function canAccess(role: StaffRole, access: Access): boolean {
  if (access.systemAdminOnly) return role === "SYSTEM_ADMIN";
  if (role === "TEACHER") return access.teacher === true;
  return (
    access.capabilities !== null &&
    isAdministrativeRole(role) &&
    hasCapabilities(role, access.capabilities)
  );
}

/**
 * The roles `access` admits, administrative profiles first. The page guard switches a member
 * with several profiles to the first one they hold.
 */
export function rolesFor(access: Access): StaffRole[] {
  return [...ADMINISTRATIVE_ROLES, "TEACHER" as const].filter((role) => canAccess(role, access));
}

export { hasCapability, isAdministrativeRole, type Capability } from "@lazuli/auth/capabilities";
