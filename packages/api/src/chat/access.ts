import { hasCapability, type Capability } from "@lazuli/auth/capabilities";
import type { StaffUser } from "../trpc/context.js";

/**
 * Classes of restricted data a chat tool may expose. A tool declares at most one, beside its
 * definition; a tool without a class reads nothing restricted.
 */
export const CHAT_DATA_CLASSES = ["revenue-totals"] as const satisfies readonly Capability[];

export type ChatDataClass = (typeof CHAT_DATA_CLASSES)[number];

/** What the acting profile may read through the chat. Tools ask it at call time. */
export type ChatAccess = { allows: (dataClass: ChatDataClass) => boolean };

/** Used where tools are only described or validated and never executed. */
export const NO_CHAT_ACCESS: ChatAccess = { allows: () => false };

/** Profiles the lab's "Ver como" selector can simulate. */
export const CHAT_VIEW_AS_PROFILES = ["dev", "admin", "restricted-admin", "operations"] as const;

export type ChatViewAsProfile = (typeof CHAT_VIEW_AS_PROFILES)[number];

export function isChatViewAsProfile(value: string): value is ChatViewAsProfile {
  return CHAT_VIEW_AS_PROFILES.some((profile) => profile === value);
}

const PROFILE_ROLES = new Map<ChatViewAsProfile, StaffUser["role"]>([
  ["dev", "SYSTEM_ADMIN"],
  ["admin", "ADMIN"],
  ["restricted-admin", "COORDINATOR"],
  ["operations", "SECRETARY"],
]);

/**
 * The access of one chat request. A simulated profile is honoured only for a real SYSTEM_ADMIN and
 * only narrows what that identity already has: the result is the intersection, so a profile can
 * never grant a class. Any other identity that sends one keeps exactly its own access.
 */
export function chatAccessFor(
  staffUser: Pick<StaffUser, "role">,
  viewAs?: ChatViewAsProfile,
): ChatAccess {
  const simulated =
    viewAs !== undefined && staffUser.role === "SYSTEM_ADMIN"
      ? PROFILE_ROLES.get(viewAs)
      : undefined;
  return {
    allows: (dataClass) =>
      hasCapability(staffUser.role, dataClass) &&
      (simulated === undefined || hasCapability(simulated, dataClass)),
  };
}
