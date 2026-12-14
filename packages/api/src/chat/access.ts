import type { StaffUser } from "../trpc/context.js";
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

/** Only the unrestricted system role can assume a lesser profile. Keep its signed-in id. */
export function chatAccessFor(staffUser: StaffUser, viewAs?: ChatViewAsProfile): StaffUser {
  const role = staffUser.role === "SYSTEM_ADMIN" && viewAs ? PROFILE_ROLES.get(viewAs) : undefined;
  return { ...staffUser, role: role ?? staffUser.role, client: "chat" };
}
