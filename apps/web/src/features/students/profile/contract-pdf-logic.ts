import { useEffect, useRef, useState } from "react";
import type { RouterInputs } from "@lazuli/api";
import { contractPreviewFingerprint, type StudentContractPreviewInput } from "@lazuli/domain";
import { type ClientError, trpc } from "~/lib/trpc";

export type ContractPdfRequest = Omit<
  RouterInputs["finance"]["requestContractPreviewPdf"],
  "previewFingerprint"
>;
type Client = ReturnType<typeof trpc.useUtils>["client"];
type DownloadState = "idle" | "pending" | "downloaded" | "failed" | "conflict";
const POLL_MS = 1500;
const TIMEOUT_MS = 180_000;
const URL_LIFETIME_MS = 30_000;

async function savePdf(id: string, signal: AbortSignal): Promise<void> {
  const response = await fetch("/api/contract-previews/" + encodeURIComponent(id), {
    signal,
    cache: "no-store",
  });
  if (!response.ok || response.headers.get("Content-Type")?.split(";")[0] !== "application/pdf")
    throw new Error("DOWNLOAD_FAILED");
  const blob = await response.blob();
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "Lazuli - Contrato.pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS);
}

export async function downloadContractPdf(
  client: Client,
  {
    request,
    input,
    signal,
  }: { request: ContractPdfRequest; input: StudentContractPreviewInput; signal: AbortSignal },
): Promise<void> {
  const previewFingerprint = await contractPreviewFingerprint(input);
  signal.throwIfAborted();
  const { id } = await client.finance.requestContractPreviewPdf.mutate(
    { ...request, previewFingerprint },
    { signal },
  );
  while (!signal.aborted) {
    const status = await client.finance.contractPreviewPdfStatus.query({ id }, { signal });
    if (status === "ready") return savePdf(id, signal);
    if (status === "failed") throw new Error("GENERATION_FAILED");
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  signal.throwIfAborted();
}

export function useContractPdf(): {
  state: DownloadState;
  reset: () => void;
  download: (request: ContractPdfRequest, input: StudentContractPreviewInput) => Promise<void>;
} {
  const { client } = trpc.useUtils();
  const controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<DownloadState>("idle");
  useEffect(() => () => controller.current?.abort(), []);
  async function download(
    request: ContractPdfRequest,
    input: StudentContractPreviewInput,
  ): Promise<void> {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setState("pending");
    const signal = AbortSignal.any([current.signal, AbortSignal.timeout(TIMEOUT_MS)]);
    try {
      await downloadContractPdf(client, { request, input, signal });
      if (!current.signal.aborted) setState("downloaded");
    } catch (error) {
      if (!current.signal.aborted)
        setState(isConflict(error as Error | ClientError) ? "conflict" : "failed");
    } finally {
      controller.current = null;
    }
  }
  return { state, download, reset: () => setState("idle") };
}
function isConflict(error: Error | ClientError): boolean {
  return "data" in error && error.data?.code === "CONFLICT";
}
