/**
 * Pure domain calculators and invariants — no Prisma, no I/O.
 * Reused by tRPC procedures, workers, tests, and report builders (§3.2).
 */

export const DOMAIN_PACKAGE = "@lazuli/domain" as const;
export {
  calculateStudentHealth,
  studentHealthLevel,
  STUDENT_HEALTH_WEIGHTS,
  type StudentHealthIndicator,
  type StudentHealthInput,
} from "./student-health.js";

export {
  expenseInstallments,
  monthlyExpenseCount,
  monthlyExpenseForecastEnd,
  monthlyExpenseOccurrences,
} from "./expense-installments.js";
export { resolveSemesterForDate, SemesterBucketError } from "./semester.js";
export type { SemesterBucketErrorCode, SemesterWindow } from "./semester.js";
export {
  generatePortalClassName,
  modelClassName,
  formatClassScheduleType,
  type ClassNameInput,
  type PortalClassNameSlot,
  type Weekday,
} from "./class-portal-name.js";
export { findNextStageInTrack, type StageInTrack } from "./stage-sequence.js";
export {
  brazilFederalHolidaysForYear,
  type BrazilFederalHoliday,
} from "./brazil-federal-holidays.js";
export {
  isSameDayInSaoPaulo,
  sessionEndInstant,
  saoPauloDateOnly,
  type SaoPauloMonthDateOnlyUtcBounds,
  saoPauloMidnightToInstant,
  saoPauloMonthDateOnlyUtcBounds,
  type SaoPauloMonthInstantBounds,
  saoPauloMonthInstantBounds,
  isAtLeastTomorrowInSaoPaulo,
} from "./session-time.js";
export { intersectEnrollmentSemesterWindows } from "./window-intersection.js";
export type { EnrollmentDateWindow, SemesterDateWindow } from "./window-intersection.js";
export { isSessionUntaken } from "./session-status.js";
export { deriveMakeupDisplayStatus, type MakeupDisplayStatus } from "./makeup-status.js";
export { computeAttendancePercent, type AttendancePercent } from "./attendance-percent.js";
export {
  deriveFirstDueDate,
  FINANCE_DUE_DAY_FIFTEENTH,
  FINANCE_DUE_DAY_FIFTH,
  FINANCE_DUE_DAY_TENTH,
  FINANCE_DUE_DAY_TWENTIETH,
  FINANCE_DUE_DAY_TWENTY_FIFTH,
  FINANCE_DUE_DAYS,
  generateInstallments,
  manyInstallments,
  type ManyInstallments,
  InstallmentGenerationError,
  type DueDay,
  type GeneratedInstallment,
  type InstallmentGenerationErrorCode,
} from "./installment-generation.js";
export {
  deriveInstallmentLedger,
  deriveInstallmentLedgers,
  deriveOrderLedger,
  derivePaymentEntryRemainder,
  isNegotiableInstallment,
  type DeriveInstallmentLedgerInput,
  type DeriveOrderLedgerInput,
  type DerivePaymentEntryRemainderInput,
  type InstallmentDisplayStatus,
  type InstallmentLedger,
  type OrderDisplayStatus,
  type OrderLedger,
  type OverdueAgeBucket,
  type PaymentEntryRemainder,
} from "./finance-ledger.js";
export {
  buildReceivablesSnapshot,
  isDueInSaoPauloMonth,
  type ReceivablesAgeBuckets,
  type ReceivablesSnapshot,
  type ReceivablesSnapshotInstallment,
} from "./receivables-dashboard.js";
export { toWhatsAppUrl } from "./whatsapp-url.js";
export {
  addCalendarMonths,
  nearestContractUnits,
  monthlyDueDate,
  previewMonthlyContract,
  shortenedDueDay,
  priceAfterDiscountCents,
  punctualityDiscountOnPayment,
} from "./monthly-contract.js";
export {
  averageInstallment,
  installmentAmounts,
  splitPrincipal,
  tuitionFloorCents,
} from "./installment-amounts.js";
export type { ContractWarning, MonthlyContractTerms } from "./monthly-contract.js";

export {
  deriveContractFinancialSummary,
  deriveContractServiceStatus,
  suggestContractForDate,
  type ContractFinancialStatus,
  type ContractFinancialSummary,
  type ContractServiceStatus,
} from "./contract-status.js";
export {
  quoteSettlement,
  settlementInterestDetails,
  type SettlementInput,
  type SettlementPayment,
  type SettlementQuote,
} from "./payment-settlement.js";
export {
  fitReceipt,
  historyCorrections,
  lastFactDate,
  recordReceipt,
  recordRefund,
  settledFrom,
  type FittedReceipt,
  type LaterFacts,
  type PricedReceipt,
  type ReceiptChoice,
  type ReceiptRefusal,
  type ReceiptRequest,
  type SettledParts,
} from "./settlement-receipt.js";
export {
  completedDiscount,
  settlementCorrections,
  settlementKnownOn,
  type SettlementCorrections,
  type SettlementHistory,
} from "./settlement-corrections.js";
export {
  manualInterestCents,
  manualInterestRate,
  type ManualInterestRate,
} from "./manual-charges.js";
export { CLASS_REFERENCE_CAPACITY, classOccupancyLevel } from "./class-occupancy.js";
export {
  weekDates,
  weekdayOf,
  effectiveTeacherId,
  intervalsOverlap,
  responsibleTeacherId,
  teachingMinutes,
  teacherWeekMinutes,
  type TeacherCommitment,
  type TeacherWeekday,
} from "./teacher-schedule.js";

export {
  studentFinanceSummary,
  type StudentFinanceSummary,
  type StudentFinanceDebtState,
  type StudentFinancePaymentState,
} from "./student-finance.js";

export { planningBand } from "./planning-band.js";

export * from "./student-attendance.js";
export {
  ACADEMIC_COMPETENCES,
  ACADEMIC_PASS_SCORE,
  ACADEMIC_MAX_SCORE,
  assessmentResults,
  assessmentStatus,
  type AcademicCompetence,
  type AssessmentPhase,
  type AcademicGrade,
  type CompetenceResult,
} from "./assessment.js";
export {
  contractPayerRole,
  suggestedContractSigner,
  type ContractSigner,
} from "./contract-signer.js";
export {
  MIN_CLASSMATES_TO_COMPARE,
  compareWithClass,
  type ClassComparison,
  type ComparedCompetence,
} from "./class-comparison.js";
export {
  normalizeAttendanceName,
  matchAttendanceNames,
  attendanceDistance,
  type AttendanceNameCandidate,
  type AttendancePoint,
} from "./student-attendance.js";
export * from "./compensated-attendance.js";
export * from "./semester-organization.js";
export * from "./continuity.js";
export { type StudentSettlement } from "./student-finance.js";

export { normalizeSearch } from "./search.js";

export * from "./contract-termination.js";
export {
  INITIAL_MATERIAL_PRICING,
  materialFinalPriceQuote,
  materialFinalSaleQuote,
  materialPriceQuote,
  materialScholarshipQuote,
  materialInstallmentPlan,
  CARD_FEE_BEARERS,
  type CardFeeBearer,
  cardFeeQuote,
  schoolReceiptCents,
  isCardFee,
  reversedCardFeeCents,
} from "./material-pricing.js";
export {
  MATERIAL_REMINDER_DAYS,
  materialReminderState,
  materialSalePaid,
  type MaterialSaleInstallment,
  stageMaterialAttention,
} from "./material-reminder.js";
export {
  TEACHING_HOUR_MINUTES,
  DEFAULT_TEACHING_MODALITY,
  assertTeachingProgram,
  type TrackAgeGroup,
  type ProgramActivityKind,
  type TeachingProgramImport,
} from "./teaching-program.js";
export { studentPendingActions, type PendingAction } from "./pending-actions.js";
export {
  REGISTRATION_DOCUMENT_KINDS,
  requiredRegistrationDocuments,
  missingRegistrationDocuments,
  type RegistrationDocumentKind,
} from "./registration-documents.js";
export { contractReduction, type ContractReductionLine } from "./contract-reduction.js";

export { extractIdentityDocument } from "./identity-extraction/extract.js";
export type {
  IdentityOcrLine,
  IdentityExtraction,
  ExtractedIdentityField,
  FieldCandidate,
  DocumentFamily,
} from "./identity-extraction/types.js";

export {
  followsOwnClass,
  periodConfirmation,
  type PeriodConfirmation,
} from "./period-confirmation.js";

export {
  LOW_HEALTH_SCORE,
  HEALTH_RECOVERY_MS,
  nextHealthPendingState,
} from "./student-health-pending.js";
export { academicActivityCanBeCancelled } from "./academic-calendar.js";
export { scheduleProgram } from "./program-schedule.js";
export { programActivityLabels } from "./program-labels.js";
export { recordedActivities } from "./recorded-activities.js";

export {
  contractCoverageEnd,
  formationContractStatus,
  formationTeachingDay,
  formationPlacementBlockers,
  formationContractWarnings,
  formationMaterialWarnings,
  formationBlocker,
  hasFormationSignal,
  MISSING_ENTRY_CONTRACT,
  type FormationContractStatus,
} from "./formation.js";

export { bookPageRange } from "./book-page-range.js";

export {
  CONTRACT_PENDING,
  contractPreviewFingerprint,
  missingStudentContractFields,
  previewStudentContract,
  type StudentContractPreviewInput,
} from "./student-contract-preview.js";
export {
  contractPreviewPerson,
  supplementContractPerson,
  contractSupplementValue,
} from "./contract-preview-person.js";
export { planMetrics, atRisk, resolveSemesterId } from "./formation-risk.js";
export * from "./pending-urgency.js";
export * from "./notes.js";
export { namesCrowd, sharesOneWhole } from "./chart-form.js";

export { redistributePrincipal } from "./redistribute-principal.js";
