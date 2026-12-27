/**
 * Prisma schema, migrations, seeds, and raw-SQL constraint migrations (§2.1, §4).
 */

export { createDbClient, db, type DatabaseClient, type TransactionClient } from "./client.js";
export { linkAdjustments, type AdjustmentOwners } from "./adjustment-links.mjs";
export type { DB as KyselyDatabase } from "./generated/kysely/types.js";
export { Prisma } from "./generated/prisma/client.js";
export { COURSE_CATALOG, seedCourseCatalog } from "./seed-course-catalog.js";
export type {
  AcademicInterruption,
  CalendarReconciliationRequest,
  Address,
  Enrollment,
  FinanceSettings,
  GeneratedArtifact,
  Guardian,
  Installment,
  InstallmentAdjustment,
  InstallmentAgreement,
  SessionGenerationRequest,
  ClassSession,
  Order,
  OrderBeneficiary,
  Payer,
  PaymentAllocation,
  PaymentEntry,
  PaymentMethod,
  PedagogicalProgress,
  ProductLine,
  SchoolClosedDay,
  Period,
  Stage,
  Student,
  Track,
} from "./generated/prisma/client.js";
export { effectiveEnrollmentHistory } from "./enrollment-history.js";
export { returnSemesterPlacementToReview } from "./semester-placement-review.js";
export { ArtifactKind, InstallmentAdjustmentType, OrderKind } from "./generated/prisma/enums.js";
export { getDatabaseUrl, getWorkspaceInitializationKey } from "./config.js";

/** Shared shape for domain entities under decision 0011. */
export type UUIDEntity = {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

export { readStudentHealthBatch } from "./student-health-batch.js";
export { readStudentHealth } from "./student-health.js";
export {
  computeEnrollmentPercentInWindow,
  computeEnrollmentsPercentInWindow,
} from "./attendance-percent.js";

export {
  contractAt,
  readFormationAcademics,
  emptyFormationAcademics,
  type FormationAcademics,
} from "./formation.js";
export { lockExpenseRecurrence } from "./expense-recurrence.js";
export { importLegacyNotes } from "./legacy-notes.js";
