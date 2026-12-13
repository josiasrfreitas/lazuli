import type { HomeGroup } from "./home-parts";
import type { PendingGroupId } from "./home-pending-rows";

/** The home API names two queues differently from the students filter. */
export const GROUP_OF_KIND: Record<HomeGroup["kind"], PendingGroupId> = {
  health: "health",
  occurrences: "occurrences",
  coverage: "coverage",
  planning: "planning",
  lessons: "lessons",
  appointments: "appointments",
  placement: "placement",
  allocation: "allocation",
  students: "class",
  documents: "documents",
  contracts: "contract",
  renewals: "renewals",
  materials: "materials",
  semester: "semester",
  nextClass: "nextClass",
};
