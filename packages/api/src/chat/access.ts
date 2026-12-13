import type { StaffUser } from "../trpc/context.js";

/**
 * Classes of restricted data a chat tool may expose. A tool declares at most one, beside its
 * definition; a tool without a class reads nothing restricted.
 */
export const CHAT_DATA_CLASSES = ["revenue-totals"] as const;

export type ChatDataClass = (typeof CHAT_DATA_CLASSES)[number];

const [REVENUE_TOTALS] = CHAT_DATA_CLASSES;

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

/**
 * DEMO SCAFFOLDING (issue #365 spike). These profiles and their capabilities are invented for the
 * lab and are not the product's permission model: the real catalog replaces this table with the
 * capabilities of the acting profile. Do not read it from product code.
 */
const DEMO_PROFILE_CAPABILITIES = new Map<ChatViewAsProfile, readonly ChatDataClass[]>([
  ["dev", [REVENUE_TOTALS]],
  ["admin", [REVENUE_TOTALS]],
  ["restricted-admin", []],
  ["operations", []],
]);

/**
 * DEMO SCAFFOLDING: until the real catalog exists, the two administrator roles read the restricted
 * data, as the owner assigned `revenue-totals` to Dev (SYSTEM_ADMIN) and Admin (ADMIN).
 */
function ownCapabilities(staffUser: Pick<StaffUser, "role">): readonly ChatDataClass[] {
  return staffUser.role === "SYSTEM_ADMIN" || staffUser.role === "ADMIN" ? CHAT_DATA_CLASSES : [];
}

/**
 * The access of one chat request. A simulated profile is honoured only for a real SYSTEM_ADMIN and
 * only narrows what that identity already has: the result is the intersection, so a profile can
 * never grant a class. Any other identity that sends one keeps exactly its own access.
 */
export function chatAccessFor(
  staffUser: Pick<StaffUser, "role">,
  viewAs?: ChatViewAsProfile,
): ChatAccess {
  const own = ownCapabilities(staffUser);
  if (viewAs === undefined || staffUser.role !== "SYSTEM_ADMIN")
    return { allows: (dataClass) => own.includes(dataClass) };
  const simulated = DEMO_PROFILE_CAPABILITIES.get(viewAs) ?? [];
  return { allows: (dataClass) => own.includes(dataClass) && simulated.includes(dataClass) };
}
