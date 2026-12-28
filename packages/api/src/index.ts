/**
 * tRPC routers, procedures, RBAC middleware, service orchestration (§2.1, §5).
 * The BFF boundary: all web writes go through these procedures.
 *
 * Note: must NOT import `@lazuli/worker-handlers` (Playwright/PDF/GCS/email) —
 * heavy work is enqueued via `@lazuli/job-contracts` only.
 */

import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";

import type { AppRouter } from "./root.js";

export const API_PACKAGE = "@lazuli/api" as const;
export { receiveAssessmentFile, downloadAssessmentFile } from "./assessment-files/transport.js";
export {
  receiveSupplierPaymentProof,
  downloadSupplierPaymentProof,
} from "./finance/supplier-payment-proofs.js";
export { receivePaymentProof, downloadPaymentProof } from "./finance/payment-proof-transport.js";
export {
  receivePaymentReversalProof,
  downloadPaymentReversalProof,
} from "./finance/payment-reversal-proof-transport.js";

export { appRouter, createCaller } from "./root.js";
export type { AppRouter } from "./root.js";
export {
  adminProcedure,
  capabilityProcedure,
  createCallerFactory,
  protectedProcedure,
  publicProcedure,
  router,
  staffProcedure,
  systemAdminProcedure,
  teacherProcedure,
} from "./trpc/init.js";
export { createTRPCContext } from "./trpc/context.js";
export { listingForModel, queryTool, runQueryTool } from "./catalog/model/query.js";
export { instructionRules } from "./catalog/model/instructions.js";
export { BLOCK_LIMITS, filterRows } from "./catalog/model/blocks.js";
export { createAnswer, validateAnswer } from "./catalog/model/answer.js";
export type { Block, Spec } from "./catalog/model/blocks.js";
export { runDataset } from "./run-dataset.js";
export { createCatalogClientForRequest } from "./catalog/client.js";
export type { CatalogClient } from "./catalog/client.js";
export type { CatalogListing, CatalogEntry } from "./catalog/listing.js";
export type { CatalogResult, DeniedClass } from "./catalog/run.js";
export type { ModelView, ColumnSummary, ResultColumn } from "./catalog/shape.js";
export type { AppliedPeriod, ColumnType, JsonValue, Row } from "./catalog/definition.js";
export type { Context, StaffUser } from "./trpc/context.js";
export {
  assertCapability,
  assertResourceScope,
  holdsCapability,
  isAdministrator,
  resourceScope,
} from "./trpc/rbac.js";

/** Inference helper for procedure inputs, e.g. RouterInputs["someRouter"]["someProc"]. */
type RouterInputs = inferRouterInputs<AppRouter>;
/** Inference helper for procedure outputs. */
type RouterOutputs = inferRouterOutputs<AppRouter>;

export type { RouterInputs, RouterOutputs };

export { studentDocumentCapture, downloadStudentDocument } from "./student-documents/transport.js";

export { receiveTeacherFile, teacherFileResource } from "./teachers/files.js";

export { teacherMobileCapture } from "./teachers/upload-sessions.js";
export { schoolMapResponse } from "./addresses/map.js";
export { downloadTableExport } from "./table-exports/request.js";
export {
  downloadContractPreviewDocx,
  downloadContractPreviewPdf,
} from "./finance/contract-preview-pdf.js";
export { chatResponse, type ChatRefusal } from "./chat/transport.js";
export type { ChatOwnUsage, ChatProvider } from "./chat/usage-state.js";
export { chatOnHome, mayUseChatOnHome, type ChatSettingsValues } from "./chat/settings.js";
export type { ChatModelId } from "./chat/models.js";
export type { ChatUIMessage } from "./chat/tools.js";
export type { ChatViewAsProfile } from "./chat/access.js";
export type {
  AnswerDetails,
  AnswerEvent,
  AnswerFailure,
  AnswerPart,
  ChartForm,
  ChartStyle,
  TableStyle,
  PartWidth,
  NumberValue,
  NumberItem,
  ResultRequest,
  ResultWindow,
  ToolDetail as AnswerToolDetail,
} from "./assistant/answer.js";
export type { LapisEffort } from "./assistant/models.js";
export { visibleSubjects } from "./assistant/subjects.js";
export type { ShownColumn as AssistantColumn } from "./assistant/presentation.js";
export type { Cell as AssistantCell, Row as AssistantRow } from "./assistant/result.js";
export { receiveNoteFile, downloadNoteFile } from "./notes/files.js";
