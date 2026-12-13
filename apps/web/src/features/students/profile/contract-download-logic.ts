import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useEffect, useRef, useState } from "react";
import type { RouterInputs } from "@lazuli/api";
import { contractPreviewFingerprint, type StudentContractPreviewInput } from "@lazuli/domain";
import { type ClientError, trpc } from "~/lib/trpc";

export type ContractDownloadRequest = Omit<
  RouterInputs["finance"]["requestContractPreviewPdf"],
  "previewFingerprint"
>;
const contentTypes = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
type Format = keyof typeof contentTypes;
type Client = ReturnType<typeof trpc.useUtils>["client"];
type DownloadState = "idle" | "pending" | "downloaded" | "failed" | "conflict";
const POLL_MS = 1500;
const TIMEOUT_MS = 180_000;
const URL_LIFETIME_MS = 30_000;

type DocumentData = { request: ContractDownloadRequest; input: StudentContractPreviewInput };
async function saveDocument(
  id: string,
  { format, signal }: { format: Format; signal: AbortSignal },
): Promise<void> {
  const response = await fetch(
    "/api/contract-previews/" + encodeURIComponent(id) + "?format=" + format,
    {
      signal,
      cache: "no-store",
    },
  );
  if (!response.ok || response.headers.get("Content-Type")?.split(";")[0] !== contentTypes[format])
    throw new Error("DOWNLOAD_FAILED");
  const blob = await response.blob();
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = formatMessage(copyPt.formatLazuliContract, format);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS);
}

export async function downloadContract(
  client: Client,
  {
    request,
    format,
    input,
    signal,
  }: {
    format: Format;
    request: ContractDownloadRequest;
    input: StudentContractPreviewInput;
    signal: AbortSignal;
  },
): Promise<void> {
  const previewFingerprint = await contractPreviewFingerprint(input);
  signal.throwIfAborted();
  const requestPreview =
    format === "pdf"
      ? client.finance.requestContractPreviewPdf
      : client.finance.requestContractPreviewDocx;
  const previewStatus =
    format === "pdf"
      ? client.finance.contractPreviewPdfStatus
      : client.finance.contractPreviewDocxStatus;
  const { id } = await requestPreview.mutate({ ...request, previewFingerprint }, { signal });
  while (!signal.aborted) {
    const status = await previewStatus.query({ id }, { signal });
    if (status === "ready") return saveDocument(id, { format, signal });
    if (status === "failed") throw new Error("GENERATION_FAILED");
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  signal.throwIfAborted();
}

export function useContractDownload(): {
  state: DownloadState;
  format: Format;
  reset: () => void;
  download: (format: Format, data: DocumentData) => Promise<void>;
} {
  const { client } = trpc.useUtils();
  const controller = useRef<AbortController | null>(null);
  const [format, setFormat] = useState<Format>("pdf");
  const [state, setState] = useState<DownloadState>("idle");
  useEffect(() => () => controller.current?.abort(), []);
  async function download(selectedFormat: Format, { request, input }: DocumentData): Promise<void> {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setFormat(selectedFormat);
    setState("pending");
    const signal = AbortSignal.any([current.signal, AbortSignal.timeout(TIMEOUT_MS)]);
    try {
      await downloadContract(client, { format: selectedFormat, request, input, signal });
      if (!current.signal.aborted) setState("downloaded");
    } catch (error) {
      if (!current.signal.aborted)
        setState(isConflict(error as Error | ClientError) ? "conflict" : "failed");
    } finally {
      controller.current = null;
    }
  }
  return { format, state, download, reset: () => setState("idle") };
}
function isConflict(error: Error | ClientError): boolean {
  return "data" in error && error.data?.code === "CONFLICT";
}
