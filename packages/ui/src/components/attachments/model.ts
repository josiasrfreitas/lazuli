import copyPt from "../../i18n/pt.json";
import { fileProblem, formatFileSize, type FileLimits } from "../file-upload";

export type AttachmentState = "ready" | "sending" | "failed" | "refused";

export type AttachmentFile = {
  /** Stable while the file is on screen, from the choice to the end of the transfer. */
  id: string;
  /** What the server calls it. Missing until it is stored. */
  storedId?: string;
  name: string;
  size: number;
  type: string;
  /** Where to see it: the stored file, or a preview on this device while it is sent. */
  url: string;
  state: AttachmentState;
  progress?: number;
  /** Why it was refused, in a few words. */
  problem?: string;
  /** Kept until it is stored, so a failed transfer can start over. */
  source?: File;
};

export type AttachmentLimits = FileLimits & {
  /** The accepted formats in words: "PDF, JPG ou PNG". */
  acceptLabel: string;
  maxFiles: number;
};

const MAX_MEGABYTES = 50;
const KIBIBYTE = 1024;
export const DOCUMENT_LIMITS: AttachmentLimits = {
  accept: "application/pdf,image/jpeg,image/png",
  acceptLabel: "PDF, JPG ou PNG",
  maxSize: MAX_MEGABYTES * KIBIBYTE * KIBIBYTE,
  maxFiles: 10,
};

export function refusalReason(file: File, limits: AttachmentLimits): string | null {
  const problem = fileProblem(file, limits);
  if (problem === "empty") return copyPt.attachmentIsEmpty;
  if (problem === "type") return `Só ${limits.acceptLabel}`;
  if (problem === "size") return `Maior que ${formatFileSize(limits.maxSize)}`;
  return null;
}

export const isImage = (file: { type: string }): boolean => file.type.startsWith("image/");

/** The state in words, or null when the file is simply there. */
export function attachmentStatus(
  file: Pick<AttachmentFile, "state" | "progress" | "problem">,
): string | null {
  if (file.state === "sending") return `Enviando ${Math.round(file.progress ?? 0)}%`;
  if (file.state === "failed") return copyPt.fileNotSent;
  return file.state === "refused" ? (file.problem ?? copyPt.fileNotSent) : null;
}
