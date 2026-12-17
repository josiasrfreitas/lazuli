import { destinations } from "./destinations.js";
import { followUps } from "./follow-ups.js";
import { interventions } from "./interventions.js";
import { occurrences } from "./occurrences.js";
import { teachers } from "./teachers.js";
import { schedules } from "./schedules.js";
import { lessons } from "./lessons.js";
import { attendance } from "./attendance.js";
import { enrollments } from "./enrollments.js";
import { classes } from "./classes.js";
import { installments } from "./installments.js";
import { students } from "./students.js";
import { createRegistry } from "./registry.js";

export const sources = [
  installments,
  students,
  classes,
  enrollments,
  attendance,
  lessons,
  schedules,
  teachers,
  destinations,
  followUps,
  interventions,
  occurrences,
] as const;
export const readSource = createRegistry(sources);
