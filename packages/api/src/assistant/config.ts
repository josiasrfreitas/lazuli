export function lunaLabEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.NODE_ENV !== "test" &&
    process.env.LAZULI_ENV === "local" &&
    process.env.ASSISTANT_LAB_MODEL === "gpt-6-luna"
  );
}
