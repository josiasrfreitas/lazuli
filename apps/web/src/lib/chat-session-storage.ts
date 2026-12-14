/**
 * Where the chat keeps a conversation for the tab's session. Nothing is sent to the server: the
 * key is per signed-in person, it lives in `sessionStorage` only, and sign-out removes every key.
 */
const KEY_PREFIX = "lazuli:chat-session:";

export function chatSessionKey(personId: string): string {
  return `${KEY_PREFIX}${personId}`;
}

/** Removes the stored conversation of every person; called on sign-out. */
export function clearChatSessions(): void {
  try {
    const storage = globalThis.sessionStorage;
    const keys = Array.from({ length: storage.length }, (_unused, index) => storage.key(index));
    for (const key of keys) if (key?.startsWith(KEY_PREFIX) === true) storage.removeItem(key);
  } catch {
    // Storage can be unavailable (privacy modes); there is nothing to clear then.
  }
}
