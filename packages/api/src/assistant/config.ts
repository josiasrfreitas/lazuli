export function lunaLabEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.NODE_ENV !== "test" &&
    process.env.LAZULI_ENV === "local" &&
    process.env.ASSISTANT_LAB_MODEL === "gpt-6-luna"
  );
}
/** Where the server keeps the lists of the names rule; see `names/README.md`. */
export function nameListsFolder(): string | null {
  return process.env.ASSISTANT_NAME_LISTS_DIR || null;
}
