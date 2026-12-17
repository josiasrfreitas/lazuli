import { holdsCapability } from "../trpc/rbac.js";
import type { StaffUser } from "../trpc/context.js";
import { sources as registered } from "./sources/index.js";
import type { Source } from "./sources/contract.js";

/**
 * Keys of the sources this person can ask about, by the same rule as the conversation's catalog.
 * The screen offers only what can be answered, so a new source brings its own suggestions.
 */
export function visibleSubjects(
  { role }: Pick<StaffUser, "role">,
  sources: readonly Source[] = registered,
): string[] {
  return sources
    .filter((source) => holdsCapability({ role, client: "chat" }, ...source.capabilities))
    .map((source) => source.key);
}
