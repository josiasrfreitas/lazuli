"use client";
import { createContext, useContext, useMemo, type ReactElement, type ReactNode } from "react";

import type { StaffRole } from "@lazuli/auth/roles";

import {
  canAccess,
  hasCapability,
  isAdministrativeRole,
  type Access,
  type Capability,
} from "./access";

/** The acting role of the signed-in member, resolved on the server by the `(app)` layout. */
const StaffRoleContext = createContext<StaffRole | null>(null);

export function StaffAccessProvider({
  role,
  children,
}: {
  role: StaffRole;
  children: ReactNode;
}): ReactElement {
  return <StaffRoleContext.Provider value={role}>{children}</StaffRoleContext.Provider>;
}

export type StaffAccess = {
  role: StaffRole | null;
  /** Whether the acting role holds `capability`. */
  can: (capability: Capability) => boolean;
  /** Whether the acting role may open what `access` guards. */
  allows: (access: Access) => boolean;
  administrative: boolean;
};

/**
 * What the signed-in member may see, for client components. Outside the application shell there
 * is no member, and every check fails closed.
 */
export function useStaffAccess(): StaffAccess {
  const role = useContext(StaffRoleContext);
  return useMemo(() => staffAccessFor(role), [role]);
}

export function staffAccessFor(role: StaffRole | null): StaffAccess {
  return {
    role,
    can: (capability) => role !== null && hasCapability(role, capability),
    allows: (access) => role !== null && canAccess(role, access),
    administrative: role !== null && isAdministrativeRole(role),
  };
}
