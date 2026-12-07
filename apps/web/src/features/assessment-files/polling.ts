const IN_FLIGHT = new Set(["UPLOADING", "RECEIVED", "PROCESSING"]);
export const FILE_PROCESSING_REFRESH_MS = 5000;

/**
 * Polls a proof list only while the server is still receiving or reading a file. The upload
 * queue invalidates the list when a local transfer finishes, so idle pages stay quiet.
 */
export function fileListRefreshInterval(
  rows: readonly { status: string }[] | undefined,
): number | false {
  return rows?.some((row) => IN_FLIGHT.has(row.status)) ? FILE_PROCESSING_REFRESH_MS : false;
}
