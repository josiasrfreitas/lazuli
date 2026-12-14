import { hasCapability, type Capability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

import type { ListedItem } from "../../analytics/views";

/** An entry of `catalog.list` with what it requires (the listing carries it for every item). */
export type ListingItem = ListedItem & { requires: readonly Capability[] };

/**
 * The listing as a narrower role would get it: an item stays allowed only if the role also holds
 * every capability it requires. For a SYSTEM_ADMIN's profile preview, so the page never even
 * requests a view the previewed role could not read (nothing fetched is hidden afterwards).
 */
export function listingFor(listing: readonly ListingItem[], role: StaffRole): ListedItem[] {
  return listing.map((item) => ({
    key: item.key,
    allowed: item.allowed && item.requires.every((capability) => hasCapability(role, capability)),
  }));
}
