import {
  processContractPreviewDocx,
  processContractPreviewPdf,
  processTableExport,
} from "@lazuli/worker-handlers/exports";
import { flush } from "./instrumentation.js";
import { refreshStudentHealthPending } from "@lazuli/worker-handlers";
import { processAssessmentFile } from "@lazuli/worker-handlers/assessment-files";
import { processStudentDocument } from "@lazuli/worker-handlers/student-documents";
import { processCalendarReconciliation } from "@lazuli/worker-handlers/calendar";
import { processSessionGeneration } from "@lazuli/worker-handlers/sessions";
import {
  CONTRACT_PREVIEW_DOCX_WORKFLOW,
  contractPreviewDocxPayloadSchema,
  CONTRACT_PREVIEW_PDF_WORKFLOW,
  contractPreviewPdfPayloadSchema,
  TABLE_EXPORT_WORKFLOW,
  tableExportPayloadSchema,
  STUDENT_HEALTH_REFRESH_WORKFLOW,
  studentHealthRefreshPayloadSchema,
  CALENDAR_RECONCILE_WORKFLOW,
  calendarReconciliationPayloadSchema,
  ASSESSMENT_FILE_WORKFLOW,
  type AssessmentFilePayload,
  STUDENT_DOCUMENT_WORKFLOW,
  studentDocumentPayloadSchema,
  type StudentDocumentPayload,
  SESSIONS_GENERATE_WORKFLOW,
  type SessionsGeneratePayload,
} from "@lazuli/job-contracts";
import { getHatchetClient } from "@lazuli/integrations/hatchet";
import { db } from "@lazuli/db";
import { runWithReadiness } from "./readiness.js";
import { runJob } from "./run-job.js";
import { createPeriodicTasks } from "./periodic-tasks.js";
import { reportError, safeError } from "@lazuli/logging";
import { logger } from "./logger.js";

const TELEMETRY_FLUSH_TIMEOUT_MS = 2000;

type GenerationResult = Awaited<ReturnType<typeof processSessionGeneration>>;
async function start(): Promise<void> {
  const hatchet = await getHatchetClient();
  const worker = await createWorker(hatchet);
  let stopping = false;
  const shutdown = (): void => {
    if (stopping) return;
    stopping = true;
    void worker.stop();
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, shutdown);
  logger.info({ slots: 1 }, "Worker starting");
  try {
    await runWithReadiness(worker);
  } finally {
    await db.$disconnect();
  }
}
async function createWorker(
  hatchet: Awaited<ReturnType<typeof getHatchetClient>>,
): Promise<Awaited<ReturnType<Awaited<ReturnType<typeof getHatchetClient>>["worker"]>>> {
  const sessions = hatchet.task<SessionsGeneratePayload, GenerationResult>({
    name: SESSIONS_GENERATE_WORKFLOW,
    retries: 0,
    executionTimeout: "2m",
    scheduleTimeout: "5m",
    fn: (payload) =>
      runJob(SESSIONS_GENERATE_WORKFLOW, () => processSessionGeneration({ database: db, payload })),
  });
  const files = hatchet.task<AssessmentFilePayload, { status: string }>({
    name: ASSESSMENT_FILE_WORKFLOW,
    retries: 0,
    executionTimeout: "2m",
    scheduleTimeout: "5m",
    fn: (payload) =>
      runJob(ASSESSMENT_FILE_WORKFLOW, () => processAssessmentFile({ database: db, payload })),
  });
  const documents = hatchet.task<StudentDocumentPayload, { status: string }>({
    name: STUDENT_DOCUMENT_WORKFLOW,
    retries: 0,
    executionTimeout: "2m",
    scheduleTimeout: "5m",
    fn: (payload) =>
      runJob(STUDENT_DOCUMENT_WORKFLOW, () => processStudentDocumentPayload(payload)),
  });
  const calendar = hatchet.task<{ requestId: string }, { status: string }>({
    name: CALENDAR_RECONCILE_WORKFLOW,
    retries: 0,
    executionTimeout: "2m",
    scheduleTimeout: "5m",
    fn: (input) =>
      runJob(CALENDAR_RECONCILE_WORKFLOW, async () => {
        const { requestId } = calendarReconciliationPayloadSchema.parse(input);
        await processCalendarReconciliation(db, requestId);
        return { status: "COMPLETED" };
      }),
  });
  const health = hatchet.task<{ studentId: string }, { status: string }>({
    name: STUDENT_HEALTH_REFRESH_WORKFLOW,
    retries: 0,
    executionTimeout: "2m",
    scheduleTimeout: "5m",
    fn: (input) =>
      runJob(STUDENT_HEALTH_REFRESH_WORKFLOW, async () => {
        const { studentId } = studentHealthRefreshPayloadSchema.parse(input);
        await refreshStudentHealthPending(db, studentId);
        return { status: "COMPLETED" };
      }),
  });
  return hatchet.worker("school", {
    slots: 1,
    durableSlots: 1,
    workflows: [
      ...createArtifactTasks(hatchet),
      sessions,
      files,
      documents,
      calendar,
      health,
      ...createPeriodicTasks(hatchet),
    ],
    handleKill: false,
  });
}
/** Generated files: contract previews and table exports. */
function createArtifactTasks(
  hatchet: Awaited<ReturnType<typeof getHatchetClient>>,
): ReturnType<Awaited<ReturnType<typeof getHatchetClient>>["task"]>[] {
  const previews = hatchet.task<{ artifactId: string }, { status: string }>({
    name: CONTRACT_PREVIEW_PDF_WORKFLOW,
    retries: 0,
    executionTimeout: "2m",
    scheduleTimeout: "5m",
    fn: runContractPreviewPdf,
  });
  const editablePreviews = hatchet.task<{ artifactId: string }, { status: string }>({
    name: CONTRACT_PREVIEW_DOCX_WORKFLOW,
    retries: 0,
    executionTimeout: "2m",
    scheduleTimeout: "5m",
    fn: runContractPreviewDocx,
  });
  const exports = hatchet.task<{ artifactId: string }, { status: string }>({
    name: TABLE_EXPORT_WORKFLOW,
    retries: 0,
    executionTimeout: "5m",
    scheduleTimeout: "10m",
    fn: runTableExport,
  });
  return [previews, editablePreviews, exports];
}
function runContractPreviewPdf(payload: { artifactId: string }): Promise<{ status: string }> {
  return runJob(CONTRACT_PREVIEW_PDF_WORKFLOW, () =>
    processContractPreviewPdf(db, contractPreviewPdfPayloadSchema.parse(payload).artifactId),
  );
}
function runContractPreviewDocx(payload: { artifactId: string }): Promise<{ status: string }> {
  return runJob(CONTRACT_PREVIEW_DOCX_WORKFLOW, () =>
    processContractPreviewDocx(db, contractPreviewDocxPayloadSchema.parse(payload).artifactId),
  );
}
function runTableExport(payload: { artifactId: string }): Promise<{ status: string }> {
  return runJob(TABLE_EXPORT_WORKFLOW, () =>
    processTableExport(db, tableExportPayloadSchema.parse(payload).artifactId),
  );
}
async function processStudentDocumentPayload(
  input: StudentDocumentPayload,
): Promise<{ status: string }> {
  const payload = studentDocumentPayloadSchema.parse(input);
  await processStudentDocument(db, { id: payload.fileId });
  const file = await db.studentDocumentFile.findFirst({
    where: { id: payload.fileId },
    select: { status: true },
  });
  if (file?.status === "FAILED") throw new Error("DOCUMENT_EXTRACTION_FAILED");
  return { status: file?.status ?? "SKIPPED" };
}
try {
  await start();
} catch (error) {
  if (error instanceof Error) reportError(error, { service: "worker", operation: "startup" });
  logger.fatal(safeError(error), "Worker startup failed");
  await flush(TELEMETRY_FLUSH_TIMEOUT_MS);
  process.exitCode = 1;
}
