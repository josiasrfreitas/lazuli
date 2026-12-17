import { calendar } from "./calendar.js";
import { movements } from "./movements.js";
import { workload } from "./workload.js";
import { grades } from "./grades.js";
import { appointments } from "./appointments.js";
import { makeups } from "./makeups.js";
import { classes } from "./classes.js";
import { installments } from "./installments.js";
import { students } from "./students.js";
import { createRegistry } from "./registry.js";

export const sources = [
  installments,
  students,
  classes,
  makeups,
  appointments,
  grades,
  workload,
  movements,
  calendar,
] as const;
export const readSource = createRegistry(sources);
