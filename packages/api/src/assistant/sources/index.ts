import { materials } from "./materials.js";
import { pending } from "./pending.js";
import { visits } from "./visits.js";
import { candidates } from "./candidates.js";
import { renewals } from "./renewals.js";
import { agreements } from "./agreement-summary.js";
import { agreementInstallments } from "./agreements.js";
import { receipts } from "./receipts.js";
import { payments } from "./payments.js";
import { contracts } from "./contracts.js";
import { destinations } from "./destinations.js";
import { followUps } from "./follow-ups.js";
import { interventions } from "./interventions.js";
import { occurrences } from "./occurrences.js";
import { teachers } from "./teachers.js";
import { schedules } from "./schedules.js";
import { lessons } from "./lessons.js";
import { attendance } from "./attendance.js";
import { enrollments } from "./enrollments.js";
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
  contracts,
  payments,
  receipts,
  agreements,
  agreementInstallments,
  renewals,
  candidates,
  visits,
  pending,
  materials,
  enrollments,
  attendance,
  lessons,
  schedules,
  teachers,
  destinations,
  followUps,
  interventions,
  occurrences,
  makeups,
  appointments,
  grades,
  workload,
  movements,
  calendar,
] as const;
export const readSource = createRegistry(sources);
