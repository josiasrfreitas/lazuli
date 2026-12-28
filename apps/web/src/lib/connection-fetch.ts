import copyPt from "../i18n/pt";

/** The browser says "Failed to fetch" when the network drops, and that text reached the screen. */
export async function connectionFetch(
  input: string | URL | Request,
  init?: { signal?: AbortSignal | null | undefined },
): Promise<Response> {
  try {
    return await fetch(input, init as RequestInit);
  } catch (error) {
    // A cancelled read is not a failure; the client recognizes it by the original error.
    if (init?.signal?.aborted) throw error;
    throw new TypeError(copyPt.connectionFailed, { cause: error });
  }
}
