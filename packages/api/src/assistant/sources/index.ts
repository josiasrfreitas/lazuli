import { candidates } from "./candidates.js";
import { renewals } from "./renewals.js";
import { agreements } from "./agreements.js";
import { receipts } from "./receipts.js";
import { payments } from "./payments.js";
import { contracts } from "./contracts.js";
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
  renewals,
  candidates,
] as const;
export const readSource = createRegistry(sources);
