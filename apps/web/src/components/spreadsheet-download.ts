import type { RouterOutputs } from "@lazuli/api";

export type SpreadsheetClient = {
  reports: {
    tableExportStatus: {
      query: (
        input: { id: string },
        options: { signal: AbortSignal },
      ) => Promise<RouterOutputs["reports"]["tableExportStatus"]>;
    };
  };
};

const FORBIDDEN = 403;
const EXPORT_WAIT_MS = 960_000;
const EXPORT_POLL_MS = 1500;
const EXPORT_URL_LIFETIME_MS = 30_000;

type PendingExport = { id: string; listing: string; signal: AbortSignal };
export async function downloadExport(
  client: SpreadsheetClient,
  pending: PendingExport,
): Promise<void> {
  const { id, signal } = pending;
  const deadline = Date.now() + EXPORT_WAIT_MS;
  while (!signal.aborted) {
    const status = await client.reports.tableExportStatus.query({ id }, { signal });
    if (signal.aborted) return;
    if (status === "ready") return saveExport(pending);
    if (status === "failed" || Date.now() > deadline) throw new Error("EXPORT_FAILED");
    await new Promise<void>((resolve) => {
      function finish(): void {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      }
      const timer = setTimeout(finish, EXPORT_POLL_MS);
      signal.addEventListener("abort", finish, { once: true });
    });
  }
}
async function saveExport({ id, listing, signal }: PendingExport): Promise<void> {
  const response = await fetch("/api/table-exports/" + id, { signal });
  if (response.status === FORBIDDEN) throw new Error("FORBIDDEN");
  if (!response.ok) throw new Error("DOWNLOAD_FAILED");
  const blob = await response.blob();
  if (signal.aborted) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "Lazuli - " + listing + ".xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), EXPORT_URL_LIFETIME_MS);
}
