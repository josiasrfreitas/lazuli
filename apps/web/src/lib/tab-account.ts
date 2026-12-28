/** Which account the tabs of this browser are on: they share one session. */
const KEY = "lazuli:account";

export function announceAccount(personId: string): void {
  try {
    globalThis.localStorage.setItem(KEY, personId);
  } catch {
    // Without storage the tab still finds out when it is looked at again.
  }
}

/** Tells a tab already open, even in the background, that another person signed in. */
export function onOtherAccount(personId: string, leave: () => void): () => void {
  const heard = (event: StorageEvent): void => {
    if (event.key === KEY && event.newValue && event.newValue !== personId) leave();
  };
  globalThis.addEventListener("storage", heard);
  return () => globalThis.removeEventListener("storage", heard);
}
