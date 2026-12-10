import { linkReviewTour } from "~/features/class-organization/review-guide";
import { enrollmentTour } from "~/features/students/new-student/enrollment-guide";
import type { TourDefinition } from "./model";

/** Every tour reachable from the command palette. Add one line per new tour. */
export const tours: readonly TourDefinition[] = [enrollmentTour, linkReviewTour];
