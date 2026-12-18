export function lunaLabEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.NODE_ENV !== "test" &&
    process.env.LAZULI_ENV === "local" &&
    process.env.ASSISTANT_LAB_MODEL === "gpt-6-luna"
  );
}
/** A folder with the lists of the names rule, for tests and local machines only: see `SOURCES.md`. */
export function nameListsFolder(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  return process.env.ASSISTANT_NAME_LISTS_DIR || null;
}
