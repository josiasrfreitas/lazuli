"use client";

import type { RouterInputs } from "@lazuli/api";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { trpc } from "../lib/trpc";
import { CatalogExportAction, type CatalogExportState } from "./catalog-export-action";
import { downloadExport, type SpreadsheetClient } from "./spreadsheet-download";

export type CatalogExportRequest = RouterInputs["catalog"]["requestExport"];
type CatalogClient = SpreadsheetClient & {
  catalog: {
    requestExport: {
      mutate: (
        request: CatalogExportRequest,
        options: { signal: AbortSignal },
      ) => Promise<{ id: string }>;
    };
  };
};
type Attempt = {
  request: CatalogExportRequest;
  signal: AbortSignal;
  update: (state: CatalogExportState) => void;
};

export async function runCatalogExport(
  client: CatalogClient,
  { request, signal, update }: Attempt,
): Promise<void> {
  update("requesting");
  try {
    const { id } = await client.catalog.requestExport.mutate(request, { signal });
    if (signal.aborted) return;
    update("generating");
    await downloadExport(client, { id, listing: request.title, signal });
    if (!signal.aborted) update("ready");
  } catch (error) {
    if (signal.aborted) return;
    update(error instanceof Error ? failureState(error) : "failed");
  }
}

function failureState(error: Error): CatalogExportState {
  const data = "data" in error ? error.data : null;
  const code = data && typeof data === "object" && "code" in data ? data.code : error.message;
  if (code === "FORBIDDEN" || code === "UNAUTHORIZED") return "refused";
  return code === "TOO_MANY_REQUESTS" ? "too-many-requests" : "failed";
}

export type CatalogExport = {
  allowed: boolean;
  state: CatalogExportState;
  download: () => Promise<void>;
};

export function useCatalogExport(request: CatalogExportRequest): CatalogExport {
  const { client } = trpc.useUtils();
  const access = trpc.catalog.exportAccess.useQuery({ key: request.key, input: request.input });
  const allowed = !access.isError && access.data?.status === "allowed";
  const controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<CatalogExportState>("idle");
  const identity = JSON.stringify(request);
  useEffect(() => {
    setState("idle");
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, [identity, allowed]);
  async function download(): Promise<void> {
    if (!allowed || controller.current) return;
    const current = new AbortController();
    controller.current = current;
    try {
      await runCatalogExport(client, { request, signal: current.signal, update: setState });
    } finally {
      if (controller.current === current) controller.current = null;
    }
  }
  return { allowed, state, download };
}

export function CatalogExportButton({
  request,
  header,
  label,
  stale,
}: {
  request: CatalogExportRequest;
  header?: boolean | undefined;
  label?: string | undefined;
  /** Disables the download while the panel shows data that does not match the request. */
  stale?: boolean | undefined;
}): ReactElement | null {
  const { allowed, state, download } = useCatalogExport(request);
  return allowed ? (
    <CatalogExportAction
      header={header}
      idleLabel={label}
      title={request.title}
      state={state}
      stale={stale}
      download={() => {
        if (!stale) void download();
      }}
    />
  ) : null;
}
