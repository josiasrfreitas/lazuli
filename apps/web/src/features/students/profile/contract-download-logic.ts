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
/** Printing generates the same PDF and hands it to the browser instead of saving it. */
export type DownloadKind = Format | "print";
type Finance = ReturnType<typeof trpc.useUtils>["client"]["finance"];
/** The four calls a download makes, and nothing else of the API. */
type Client = {
  finance: {
    requestContractPreviewPdf: Pick<Finance["requestContractPreviewPdf"], "mutate">;
    requestContractPreviewDocx: Pick<Finance["requestContractPreviewDocx"], "mutate">;
    contractPreviewPdfStatus: Pick<Finance["contractPreviewPdfStatus"], "query">;
    contractPreviewDocxStatus: Pick<Finance["contractPreviewDocxStatus"], "query">;
  };
};
type DownloadState = "idle" | "pending" | "downloaded" | "failed" | "conflict";
const POLL_MS = 1500;
const TIMEOUT_MS = 180_000;
const URL_LIFETIME_MS = 30_000;
const PRINT_FRAME_ID = "contract-print-frame";

type DocumentData = { request: ContractDownloadRequest; input: StudentContractPreviewInput };
async function readDocument(
  id: string,
  { format, signal }: { format: Format; signal: AbortSignal },
): Promise<string> {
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
  return URL.createObjectURL(blob);
}

function saveDocument(url: string, format: Format): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = formatMessage(copyPt.formatLazuliContract, format);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS);
}

/** The frame outlives the print dialog, which reads from it; the next print replaces it. */
async function printDocument(url: string, signal: AbortSignal): Promise<void> {
  const previous = document.querySelector<HTMLIFrameElement>(`#${PRINT_FRAME_ID}`);
  if (previous) URL.revokeObjectURL(previous.src);
  previous?.remove();
  const frame = document.createElement("iframe");
  frame.id = PRINT_FRAME_ID;
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  await new Promise<void>((resolve, reject) => {
    frame.addEventListener("load", () => resolve(), { once: true });
    signal.addEventListener("abort", () => reject(new Error("DOWNLOAD_FAILED")), { once: true });
    frame.src = url;
    document.body.append(frame);
  });
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
}

export async function downloadContract(
  client: Client,
  {
    request,
    kind,
    input,
    signal,
  }: {
    kind: DownloadKind;
    request: ContractDownloadRequest;
    input: StudentContractPreviewInput;
    signal: AbortSignal;
  },
): Promise<void> {
  const format = kind === "print" ? "pdf" : kind;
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
    if (status === "ready") {
      const url = await readDocument(id, { format, signal });
      return kind === "print" ? printDocument(url, signal) : saveDocument(url, format);
    }
    if (status === "failed") throw new Error("GENERATION_FAILED");
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  signal.throwIfAborted();
}

export function useContractDownload(): {
  state: DownloadState;
  kind: DownloadKind;
  reset: () => void;
  download: (kind: DownloadKind, data: DocumentData) => Promise<void>;
} {
  const { client } = trpc.useUtils();
  const controller = useRef<AbortController | null>(null);
  const [kind, setKind] = useState<DownloadKind>("pdf");
  const [state, setState] = useState<DownloadState>("idle");
  useEffect(() => () => controller.current?.abort(), []);
  async function download(selected: DownloadKind, { request, input }: DocumentData): Promise<void> {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setKind(selected);
    setState("pending");
    const signal = AbortSignal.any([current.signal, AbortSignal.timeout(TIMEOUT_MS)]);
    try {
      await downloadContract(client, { kind: selected, request, input, signal });
      if (!current.signal.aborted) setState("downloaded");
    } catch (error) {
      if (!current.signal.aborted)
        setState(isConflict(error as Error | ClientError) ? "conflict" : "failed");
    } finally {
      controller.current = null;
    }
  }
  return {
    kind,
    state,
    download,
    reset: () => setState((previous) => (previous === "pending" ? previous : "idle")),
  };
}
function isConflict(error: Error | ClientError): boolean {
  return "data" in error && error.data?.code === "CONFLICT";
}
