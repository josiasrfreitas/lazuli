import {
  previewContractRestructure,
  confirmContractRestructure,
} from "./internal/contract-restructure.js";
import { restructureSchedule } from "./internal/restructure-move.js";
import { restructureHistory, undoContractRestructure } from "./internal/restructure-undo.js";
import { readContractTerms } from "./internal/restructure-terms.js";
import type { CancelMaterial } from "./internal/restructure-materials.js";
import type {
  ContractRestructurePreview,
  ContractRestructureConfirm,
  ContractRestructureUndo,
} from "@lazuli/validators";
import type { readReceivablesDataset } from "./internal/receivables-dataset.js";
import { expenseAnalytics, type ExpenseAnalytics } from "./internal/expense-analytics.js";
import {
  expenseReasonOperations,
  type ExpenseReasonOperations,
} from "./internal/expense-reasons.js";
import { expenseOperations, type ExpenseOperations } from "./internal/expenses.js";
import { treatmentInstallments } from "./internal/treatment-data.js";
import { previewTreatment } from "./internal/treatment-preview.js";
import { confirmTreatment, treatmentHistory } from "./internal/treatment-confirm.js";
import { treatmentUndoOptions, undoTreatment } from "./internal/treatment-undo.js";
import type {
  FinancialTreatmentInstallments,
  FinancialTreatmentPreview,
  FinancialTreatmentConfirm,
  FinancialTreatmentUndo,
} from "@lazuli/validators";
import { saoPauloDateOnly } from "@lazuli/domain";
import { readContract } from "./internal/contract-detail.js";
import { setContractEnrollmentFee } from "./internal/contract-enrollment-fee.js";
import { cancelMaterialOrder } from "./internal/material-cancellation.js";
import { removePlannedBook } from "./internal/planned-book-removal.js";
import { addContractMaterial, contractMaterialOptions } from "./internal/contract-materials.js";
import { readStudentBooks } from "./internal/student-books.js";
import { readStudentPeriods } from "./internal/student-periods.js";
import { readStudentLedger } from "./internal/student-ledger.js";
import { payersWithDocument, type Person } from "./internal/payers.js";
import { payerOpenCharges } from "./internal/student-ledger-others.js";
import { previewStudentLedger } from "./internal/student-ledger-preview.js";
import {
  revertStudentLedger,
  saveStudentLedger,
  studentLedgerCommand,
} from "./internal/student-ledger-save.js";
import type {
  PayerOpenChargesInput,
  RevertStudentLedgerInput,
  SaveStudentLedgerInput,
  StudentLedgerCommandInput,
} from "@lazuli/validators";
import { readStudentMaterials } from "./internal/student-materials.js";
import type {
  AddContractMaterialInput,
  ContractEnrollmentFeeInput,
  FinanceCancelChargeInput,
  FinanceCancelMaterialOrderInput,
  FinanceRemovePlannedBookInput,
} from "@lazuli/validators";
import {
  previewContractTermination,
  confirmContractTermination,
} from "./internal/contract-termination.js";
import {
  reviewTerminationUndo,
  undoContractTermination,
} from "./internal/contract-termination-undo.js";
import type { ContractTerminationConfirm, ContractTerminationUndo } from "@lazuli/validators";
import { readAnalytics } from "./internal/analytics.js";
import { readStudentSummary } from "./internal/student-summary.js";
import { readContractInstallments } from "./internal/contract-installments.js";
import {
  contractRenegotiationOptions,
  previewContractRenegotiation,
  confirmContractRenegotiation,
} from "./internal/contract-renegotiation.js";
import { readContractClosings } from "./internal/contract-closings.js";
import { previewPayments } from "./internal/payment-preview.js";
import { confirmPayments } from "./internal/payment-operation.js";
import type { PaymentPreviewInput, PaymentOperationInput } from "@lazuli/validators";
import type {
  ContractRenegotiationPreview,
  ContractRenegotiationConfirm,
} from "@lazuli/validators";
import { searchContractParties } from "./internal/contract-parties.js";
import { batchReconcile, type BatchReconcileResult } from "./internal/batch-reconcile.js";
import { listEnrollments } from "./internal/enrollment-list.js";
import {
  ENROLLMENT_STUDENTS_PER_PAGE,
  type EnrollmentPageOptions,
} from "./internal/enrollment-page.js";
import {
  createMonthlyContract,
  findCommandResult,
  listContracts,
  readContractOffer,
} from "./internal/contracts.js";
import {
  addInstallmentAdjustment,
  waiveInstallment,
  type AddInstallmentAdjustmentResult,
  type WaiveInstallmentResult,
} from "./treatments/index.js";
import { listInstallments } from "./internal/installments.js";
import { withOwedToday } from "./internal/installments-owed.js";
import {
  overdueList,
  receivablesSnapshot,
  type OverdueListResult,
} from "./internal/ledger-read.js";
import { cancelCharge, updateOrder } from "./internal/charge-changes.js";
import { createOrder, type OrderScheduleResult } from "./internal/orders.js";
import { createPayer } from "./internal/payers.js";
import {
  findPaymentCommand,
  registerPayment,
  type RegisterPaymentResult,
} from "./internal/register-payment.js";
import { paymentReversalOptions, reversePayment } from "./internal/payment-reversals.js";
import { readSettings, saveSettings, readMaterialPrice } from "./internal/settings.js";
import type { FinanceDatabase } from "./internal/shared.js";
import { overdueStudents } from "./internal/overdue-students.js";
import { readMaterialQueue, readRenewalQueue, type QueuePage } from "./internal/pending-queues.js";
import { studentOverdueTotals, type StudentOverdueTotal } from "./internal/student-balances.js";
import type { Payer } from "@lazuli/db";
import type { ReceivablesSnapshot } from "@lazuli/domain";
import type {
  financeAddInstallmentAdjustmentInputSchema,
  financeBatchReconcileInputSchema,
  financeCreateOrderInputSchema,
  financeRegisterPaymentInputSchema,
  financeReversePaymentInputSchema,
  financeUpdateOrderInputSchema,
  financeWaiveInstallmentInputSchema,
  financeInstallmentsInputSchema,
  FinanceInstallmentsOutput,
  FinanceSettingsUpdate,
  CreateMonthlyContractInput,
  payerCreateProcedureInputSchema,
  z,
} from "@lazuli/validators";

/**
 * The finance module: the single deep interface over the payer → order →
 * installment → payment → dashboard chain. tRPC procedures in ./router.ts are
 * its only callers; installment generation, ledger derivation, and dashboard
 * aggregation are implementation details behind ./internal. See D-0037.
 *
 * `db` may be a full PrismaClient (read paths) or a transaction client (mutations);
 * the router opens the transaction so the whole operation commits atomically.
 * `staffUserId` is the acting administrator, stamped onto created/updated rows.
 */
export function finance(db: FinanceDatabase, staffUserId: string): FinanceModule {
  // Cancellation is supplied by the material service when available (PR #508).
  const service: FinanceModule & { cancelMaterialOrder?: CancelMaterial } = {
    ...restructureFinance(db, staffUserId),
    confirmContractRestructure: (input) =>
      confirmContractRestructure(db, {
        ...input,
        staffUserId,
        cancelMaterialOrder: service.cancelMaterialOrder,
      }),
    ...expenseReasonOperations(db),
    ...expenseOperations(db, staffUserId),
    ...expenseAnalytics(db),
    ...treatmentFinance(db, staffUserId),
    previewTermination: (id, now) => previewContractTermination(db, { contractId: id, now }),
    confirmTermination: (values, now) =>
      confirmContractTermination({ database: db, values, now, staffUserId }),
    reviewTerminationUndo: (contractId, now) => reviewTerminationUndo(db, { contractId, now }),
    undoTermination: (values, now) =>
      undoContractTermination({ database: db, values, now, staffUserId }),
    // The dataset entry point binds the approved request to its transaction.
    receivablesDataset: async () => {
      const dataset = await import("./internal/receivables-dataset.js");
      return dataset.readReceivablesDataset(db);
    },
    ...dashboardFinance(db),
    ...studentFinance(db, staffUserId),
    contractInstallments: (values) => readContractInstallments(db, values),
    ...renegotiationFinance(db, staffUserId),
    contractClosings: async (year, now) => {
      const asOf = saoPauloDateOnly(now);
      return { ...(await readContractClosings(db, { year, asOf })), year, asOf };
    },
    previewPayments: (values, now) => previewPayments({ database: db, values, now }),
    confirmPayments: (values, now) => confirmPayments({ database: db, values, staffUserId, now }),
    readContract: (id, now) => readContract(db, { id, now }),
    addContractMaterial: (values, now = new Date()) =>
      addContractMaterial({ database: db, staffUserId, values, now }),
    cancelMaterialOrder: (values, now) =>
      cancelMaterialOrder({ database: db, staffUserId, values, now }),
    removePlannedBook: (values) => removePlannedBook(db, values),
    setContractEnrollmentFee: (values, now) =>
      setContractEnrollmentFee({ database: db, staffUserId, values, now }),
    contractMaterialOptions: () => contractMaterialOptions(db),
    readSettings: () => readSettings(db),
    readMaterialPrice: () => readMaterialPrice(db),
    saveSettings: (values) => saveSettings({ database: db, staffUserId, values }),
    createPayer: (values) => createPayer({ database: db, values, staffUserId }),
    createMonthlyContract: (values) => createMonthlyContract({ database: db, values, staffUserId }),
    findCommandResult: (values) => findCommandResult(db, values),
    listContracts: (options) => listContracts(db, options),
    listEnrollments: ({ pageSize = ENROLLMENT_STUDENTS_PER_PAGE, ...options }) =>
      listEnrollments(db, { ...options, pageSize }),
    searchContractParties: (query) => searchContractParties(db, query),
    readContractOffer: () => readContractOffer(db),
    createOrder: (values) => createOrder({ database: db, values, staffUserId }),
    updateOrder: (values) => updateOrder({ database: db, values, staffUserId }),
    cancelCharge: (values, now) => cancelCharge({ database: db, staffUserId, values, now }),
    registerPayment: (values) => registerPayment({ database: db, values, staffUserId }),
    paymentReversalOptions: (paymentEntryId) => paymentReversalOptions(db, paymentEntryId),
    reversePayment: (values, now) => reversePayment({ database: db, values, staffUserId, now }),
    findPaymentCommand: (values) => findPaymentCommand(db, values),
    batchReconcile: (values) => batchReconcile({ database: db, values, staffUserId }),
    waiveInstallment: (values) => waiveInstallment({ database: db, values, staffUserId }),
    addInstallmentAdjustment: (values) =>
      addInstallmentAdjustment({ database: db, values, staffUserId }),
    receivablesSnapshot: (now) => receivablesSnapshot(db, now),
    overdueList: (now) => overdueList(db, now),
    installments: (values, now) => listInstallments({ database: db, values, now }),
    installmentsToday: async (values, now) =>
      withOwedToday(db, { list: await listInstallments({ database: db, values, now }), now }),
    studentOverdueTotals: (values) => studentOverdueTotals({ database: db, values }),
  };
  return service;
}

function dashboardFinance(
  db: FinanceDatabase,
): Pick<FinanceModule, "analytics" | "overdueStudents" | "renewalQueue" | "materialQueue"> {
  return {
    analytics: (values) => readAnalytics(db, values),
    overdueStudents: (now) => overdueStudents(db, now),
    renewalQueue: (page) => readRenewalQueue(db, page),
    materialQueue: (page) => readMaterialQueue(db, page),
  };
}

function studentFinance(
  db: FinanceDatabase,
  staffUserId: string,
): Pick<
  FinanceModule,
  | "studentSummary"
  | "studentMaterials"
  | "studentBooks"
  | "studentPeriods"
  | "studentLedger"
  | "payerOpenCharges"
  | "studentLedgerCommand"
  | "payersWithDocument"
  | "previewStudentLedger"
  | "saveStudentLedger"
  | "revertStudentLedger"
> {
  return {
    studentSummary: (values) => readStudentSummary(db, values),
    studentMaterials: (values) => readStudentMaterials(db, values),
    studentBooks: (values) => readStudentBooks(db, values),
    studentPeriods: (values) => readStudentPeriods(db, values),
    studentLedger: (values) => readStudentLedger(db, values),
    payerOpenCharges: (values) => payerOpenCharges(db, values),
    studentLedgerCommand: (values) => studentLedgerCommand(db, values),
    payersWithDocument: (person) => payersWithDocument(db, person),
    previewStudentLedger: (values, { actorName, now }) =>
      previewStudentLedger({
        database: db,
        values,
        actor: { id: staffUserId, name: actorName },
        now,
      }),
    saveStudentLedger: (values, { actorName, now }) =>
      saveStudentLedger({ database: db, values, actor: { id: staffUserId, name: actorName }, now }),
    revertStudentLedger: (values, { actorName, now }) =>
      revertStudentLedger({
        database: db,
        values,
        actor: { id: staffUserId, name: actorName },
        now,
      }),
  };
}

function treatmentFinance(
  db: FinanceDatabase,
  staffUserId: string,
): Pick<
  FinanceModule,
  | "treatmentInstallments"
  | "previewTreatment"
  | "confirmTreatment"
  | "treatmentUndoOptions"
  | "undoTreatment"
  | "treatmentHistory"
> {
  return {
    treatmentInstallments: (values, now) => treatmentInstallments(db, { values, now }),
    previewTreatment: (values, now) => previewTreatment(db, { values, now }),
    confirmTreatment: (values, { actorName, now }) =>
      confirmTreatment({ database: db, values, actor: { id: staffUserId, name: actorName }, now }),
    treatmentUndoOptions: (installmentId) => treatmentUndoOptions(db, installmentId),
    undoTreatment: (values, { actorName, now }) =>
      undoTreatment({ database: db, values, actor: { id: staffUserId, name: actorName }, now }),
    treatmentHistory: (studentId) => treatmentHistory(db, studentId),
  };
}

function restructureFinance(
  db: FinanceDatabase,
  staffUserId: string,
): Pick<
  FinanceModule,
  | "contractTerms"
  | "contractRestructureSchedule"
  | "contractRestructureHistory"
  | "undoContractRestructure"
  | "previewContractRestructure"
> {
  return {
    contractTerms: (contractId) => readContractTerms(db, contractId),
    contractRestructureSchedule: (contractId, now) => restructureSchedule(db, { contractId, now }),
    contractRestructureHistory: (contractId) => restructureHistory(db, contractId),
    undoContractRestructure: (input) => undoContractRestructure(db, { ...input, staffUserId }),
    previewContractRestructure: (input) =>
      previewContractRestructure(db, { ...input, staffUserId }),
  };
}

function renegotiationFinance(
  db: FinanceDatabase,
  staffUserId: string,
): Pick<FinanceModule, "renegotiationOptions" | "previewRenegotiation" | "confirmRenegotiation"> {
  return {
    renegotiationOptions: (contractId, now) =>
      contractRenegotiationOptions(db, { contractId, now }),
    previewRenegotiation: (values, now) => previewContractRenegotiation(db, { values, now }),
    confirmRenegotiation: (values, { actorName, now }) =>
      confirmContractRenegotiation({
        database: db,
        values,
        actor: { id: staffUserId, name: actorName },
        now,
      }),
  };
}

export interface FinanceModule
  extends ExpenseAnalytics, ExpenseOperations, ExpenseReasonOperations {
  contractTerms: (contractId: string) => ReturnType<typeof readContractTerms>;
  contractRestructureSchedule: (
    contractId: string,
    now: Date,
  ) => ReturnType<typeof restructureSchedule>;
  contractRestructureHistory: (contractId: string) => ReturnType<typeof restructureHistory>;
  undoContractRestructure: (input: {
    values: ContractRestructureUndo;
    now: Date;
    actorName: string;
  }) => ReturnType<typeof undoContractRestructure>;
  previewContractRestructure: (input: {
    values: ContractRestructurePreview;
    now: Date;
  }) => ReturnType<typeof previewContractRestructure>;
  confirmContractRestructure: (input: {
    values: ContractRestructureConfirm;
    now: Date;
    actorName: string;
  }) => ReturnType<typeof confirmContractRestructure>;
  treatmentInstallments: (
    values: FinancialTreatmentInstallments,
    now: Date,
  ) => ReturnType<typeof treatmentInstallments>;
  previewTreatment: (
    values: FinancialTreatmentPreview,
    now: Date,
  ) => ReturnType<typeof previewTreatment>;
  confirmTreatment: (
    values: FinancialTreatmentConfirm,
    context: { actorName: string; now: Date },
  ) => ReturnType<typeof confirmTreatment>;
  treatmentUndoOptions: (installmentId: string) => ReturnType<typeof treatmentUndoOptions>;
  undoTreatment: (
    values: FinancialTreatmentUndo,
    context: { actorName: string; now: Date },
  ) => ReturnType<typeof undoTreatment>;
  treatmentHistory: (studentId: string) => ReturnType<typeof treatmentHistory>;
  readContract: (id: string, now: Date) => ReturnType<typeof readContract>;
  addContractMaterial: (
    values: AddContractMaterialInput,
    now?: Date,
  ) => ReturnType<typeof addContractMaterial>;
  cancelMaterialOrder: (
    values: FinanceCancelMaterialOrderInput,
    now: Date,
  ) => ReturnType<typeof cancelMaterialOrder>;
  removePlannedBook: (
    values: FinanceRemovePlannedBookInput,
  ) => ReturnType<typeof removePlannedBook>;
  setContractEnrollmentFee: (
    values: ContractEnrollmentFeeInput,
    now: Date,
  ) => ReturnType<typeof setContractEnrollmentFee>;
  contractMaterialOptions: () => ReturnType<typeof contractMaterialOptions>;
  studentMaterials: (values: {
    studentId: string;
    now: Date;
  }) => ReturnType<typeof readStudentMaterials>;
  studentBooks: (values: { studentId: string; now: Date }) => ReturnType<typeof readStudentBooks>;
  studentPeriods: (values: {
    studentId: string;
    now: Date;
  }) => ReturnType<typeof readStudentPeriods>;
  studentLedger: (values: { studentId: string; now: Date }) => ReturnType<typeof readStudentLedger>;
  payerOpenCharges: (
    values: PayerOpenChargesInput & { now: Date },
  ) => ReturnType<typeof payerOpenCharges>;
  studentLedgerCommand: (
    values: StudentLedgerCommandInput,
  ) => ReturnType<typeof studentLedgerCommand>;
  payersWithDocument: (person: Person) => ReturnType<typeof payersWithDocument>;
  /** Writes; only for a transaction that is thrown away. */
  previewStudentLedger: (
    values: SaveStudentLedgerInput,
    context: { actorName: string; now: Date },
  ) => ReturnType<typeof previewStudentLedger>;
  saveStudentLedger: (
    values: SaveStudentLedgerInput,
    context: { actorName: string; now: Date },
  ) => ReturnType<typeof saveStudentLedger>;
  revertStudentLedger: (
    values: RevertStudentLedgerInput,
    context: { actorName: string; now: Date },
  ) => ReturnType<typeof revertStudentLedger>;
  previewTermination: (id: string, now: Date) => ReturnType<typeof previewContractTermination>;
  confirmTermination: (
    values: ContractTerminationConfirm,
    now: Date,
  ) => ReturnType<typeof confirmContractTermination>;
  reviewTerminationUndo: (
    contractId: string,
    now: Date,
  ) => ReturnType<typeof reviewTerminationUndo>;
  undoTermination: (
    values: ContractTerminationUndo,
    now: Date,
  ) => ReturnType<typeof undoContractTermination>;
  studentSummary: (values: {
    studentId: string;
    now: Date;
  }) => ReturnType<typeof readStudentSummary>;
  contractInstallments: (values: {
    orderId: string;
    now: Date;
  }) => ReturnType<typeof readContractInstallments>;
  renegotiationOptions: (
    contractId: string,
    now: Date,
  ) => ReturnType<typeof contractRenegotiationOptions>;
  previewRenegotiation: (
    values: ContractRenegotiationPreview,
    now: Date,
  ) => ReturnType<typeof previewContractRenegotiation>;
  confirmRenegotiation: (
    values: ContractRenegotiationConfirm,
    context: { actorName: string; now: Date },
  ) => ReturnType<typeof confirmContractRenegotiation>;
  receivablesDataset: () => ReturnType<typeof readReceivablesDataset>;
  /** `months` replaces the calendar year, in order, as "YYYY-MM". */
  analytics: (values: {
    year: number;
    now: Date;
    months?: string[];
  }) => ReturnType<typeof readAnalytics>;
  contractClosings: (
    year: number,
    now: Date,
  ) => Promise<Awaited<ReturnType<typeof readContractClosings>> & { year: number; asOf: string }>;
  previewPayments: (values: PaymentPreviewInput, now: Date) => ReturnType<typeof previewPayments>;
  confirmPayments: (values: PaymentOperationInput, now: Date) => ReturnType<typeof confirmPayments>;
  readSettings: () => ReturnType<typeof readSettings>;
  readMaterialPrice: () => ReturnType<typeof readMaterialPrice>;
  saveSettings: (values: FinanceSettingsUpdate) => ReturnType<typeof saveSettings>;
  createPayer: (values: z.infer<typeof payerCreateProcedureInputSchema>) => Promise<Payer>;
  createMonthlyContract: (
    values: CreateMonthlyContractInput,
  ) => ReturnType<typeof createMonthlyContract>;
  findCommandResult: (values: CreateMonthlyContractInput) => ReturnType<typeof findCommandResult>;
  listContracts: (options: {
    page: number;
    query?: string;
    payerId?: string | undefined;
    studentId?: string | undefined;
    materialState?: "ACQUIRED" | "PLANNED" | undefined;
    scheduleType?: "REGULAR" | "PERSONALIZED" | "VIP" | undefined;
    startsFrom?: string | undefined;
    endsTo?: string | undefined;
    status?: "INADIMPLENTE" | "EM_DIA" | "QUITADO" | "SEM_SALDO" | "CANCELADO" | undefined;
    now?: Date;
  }) => ReturnType<typeof listContracts>;
  /** An export reads more students at a time than the list shows. */
  listEnrollments: (
    options: Omit<EnrollmentPageOptions, "pageSize"> & { pageSize?: number },
  ) => ReturnType<typeof listEnrollments>;
  searchContractParties: (query: string) => ReturnType<typeof searchContractParties>;
  readContractOffer: () => ReturnType<typeof readContractOffer>;
  createOrder: (
    values: z.infer<typeof financeCreateOrderInputSchema>,
  ) => Promise<OrderScheduleResult>;
  updateOrder: (
    values: z.infer<typeof financeUpdateOrderInputSchema>,
  ) => ReturnType<typeof updateOrder>;
  cancelCharge: (values: FinanceCancelChargeInput, now: Date) => ReturnType<typeof cancelCharge>;
  registerPayment: (
    values: z.infer<typeof financeRegisterPaymentInputSchema>,
  ) => Promise<RegisterPaymentResult>;
  paymentReversalOptions: (paymentEntryId: string) => ReturnType<typeof paymentReversalOptions>;
  reversePayment: (
    values: z.infer<typeof financeReversePaymentInputSchema>,
    now: Date,
  ) => ReturnType<typeof reversePayment>;
  findPaymentCommand: (
    values: z.infer<typeof financeRegisterPaymentInputSchema>,
  ) => Promise<RegisterPaymentResult | null>;
  batchReconcile: (
    values: z.infer<typeof financeBatchReconcileInputSchema>,
  ) => Promise<BatchReconcileResult>;
  waiveInstallment: (
    values: z.infer<typeof financeWaiveInstallmentInputSchema>,
  ) => Promise<WaiveInstallmentResult>;
  addInstallmentAdjustment: (
    values: z.infer<typeof financeAddInstallmentAdjustmentInputSchema>,
  ) => Promise<AddInstallmentAdjustmentResult>;
  receivablesSnapshot: (now: Date) => Promise<ReceivablesSnapshot>;
  overdueList: (now: Date) => Promise<OverdueListResult>;
  /** What each student owes inside contracts, with the facts the dashboard shows beside it. */
  overdueStudents: (now: Date) => ReturnType<typeof overdueStudents>;
  renewalQueue: (page: QueuePage) => ReturnType<typeof readRenewalQueue>;
  materialQueue: (page: QueuePage) => ReturnType<typeof readMaterialQueue>;
  installments: (
    values: z.infer<typeof financeInstallmentsInputSchema>,
    now: Date,
  ) => Promise<FinanceInstallmentsOutput>;
  /** The same list with what its overdue charges are worth today, for who reads one payer. */
  installmentsToday: FinanceModule["installments"];
  /** One derived finance fact per student, for listings (see student-balances.ts). */
  studentOverdueTotals: (values: {
    studentIds: readonly string[];
    now: Date;
  }) => Promise<StudentOverdueTotal[]>;
}

export type { BatchReconcileResult } from "./internal/batch-reconcile.js";
export type { AddInstallmentAdjustmentResult, WaiveInstallmentResult } from "./treatments/index.js";
export {
  lockOrderInstallments,
  readStudentRemovalFinance,
  type StudentRemovalFinance,
} from "./internal/student-removal.js";
export type { OverdueListResult } from "./internal/ledger-read.js";
export type { OrderScheduleResult } from "./internal/orders.js";
export type { RegisterPaymentResult } from "./internal/register-payment.js";
export type { StudentOverdueTotal } from "./internal/student-balances.js";

export {
  ADJUSTMENT_BELOW_PAID_MESSAGE,
  ADJUSTMENT_BELOW_ZERO_MESSAGE,
  CANCELLED_ORDER_INSTALLMENT_MESSAGE,
  DISCOUNT_REASON_REQUIRED_MESSAGE,
  ENTRY_OVER_ALLOCATION_MESSAGE,
  INSTALLMENT_ALREADY_WAIVED_MESSAGE,
  INSTALLMENT_NOT_FOUND_MESSAGE,
  INSTALLMENT_NOTHING_TO_WAIVE_MESSAGE,
  INSTALLMENT_OVER_ALLOCATION_MESSAGE,
  INSTALLMENT_PAYER_MISMATCH_MESSAGE,
  INVALID_ADJUSTMENT_SIGN_MESSAGE,
  ORDER_LOCKED_MESSAGE,
  ORDER_NOT_FOUND_MESSAGE,
  PAYER_NOT_FOUND_MESSAGE,
  STUDENT_NOT_FOUND_MESSAGE,
  WAIVED_INSTALLMENT_ADJUSTMENT_MESSAGE,
  WAIVED_INSTALLMENT_ALLOCATION_MESSAGE,
} from "./internal/shared.js";

export { readAcquiredStages } from "@lazuli/db/material-purchases";

export { readStudentAgreements, requireStudentAgreement } from "./internal/student-agreements.js";

export {
  financialPendingStudentFacts,
  financialPendingStudentWhere,
  type FinancialPendingFacts,
} from "./internal/pending-students.js";

export {
  readOverdueContracts,
  withDebtToday,
  type OverdueContractToday,
} from "./internal/overdue-contracts.js";

// The analytical adapter uses the same ledger definitions as finance analytics.
export { ledgerQuery, forecastQuery, forecastBalance } from "./internal/installments-query.js";
export { moneySeries } from "./internal/money-series.js";
export { upcoming } from "./internal/upcoming.js";
export { buildStudentPeriods, settlementOrderIds } from "./internal/student-periods.js";
export { enrollmentMaterialOutlook } from "./internal/upcoming-material.js";
export { installmentDetails } from "./internal/installment-details.js";
export { installmentSnapshot } from "./internal/installments.js";
export { cashMovements } from "./internal/cash-movements.js";
export { renewalFinance, type RenewalFinance } from "./internal/central-finance.js";
export { contractSnapshot } from "./internal/contracts.js";
export { saveSignature } from "./internal/signature.js";
export { readStudentLedgers } from "./internal/student-ledger.js";
export { readContractDraftTerms } from "./internal/student-summary.js";
export {
  activeAllocation,
  allocationAmounts,
  paymentAmounts,
  receiptFields,
} from "./internal/student-payments-query.js";
export { studentPaymentWhere } from "./internal/student-payments-query.js";
export {
  activeAgreementInstallment,
  agreementHistoryInstallment,
} from "./internal/installment-details.js";
export { treatedBalance } from "./internal/treatment-preview.js";
