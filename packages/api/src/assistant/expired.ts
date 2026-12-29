/**
 * A busy moment of the database used to throw away a whole answer that was already written.
 * Only for reads: what expired changed nothing, so doing it once more is safe.
 */
export async function againIfExpired<T>(read: () => Promise<T>, signal: AbortSignal): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const expired = error instanceof Error && "code" in error && error.code === "P2028";
    if (!expired) throw error;
    signal.throwIfAborted();
    return read();
  }
}
