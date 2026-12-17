import type { AssistantLab } from "./assistant-lab";

type LabModule = { AssistantLab: typeof AssistantLab };

/**
 * Opens the lab, or null outside development. The comparison has to stand right beside the import:
 * the production build resolves it and drops the import, so the recordings are never compiled.
 */
export const loadAssistantLab: (() => Promise<LabModule>) | null =
  process.env.NODE_ENV === "development" ? () => import("./assistant-lab") : null;
