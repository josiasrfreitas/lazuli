export const THEME_STORAGE_KEY = "lazuli-theme";

/** Synchronous head script. The server fallback is also dark when storage is unavailable. */
export const THEME_BOOTSTRAP = `(() => {
  const key = '${THEME_STORAGE_KEY}';
  function apply(saved) {
    const light = saved === 'light';
    const root = document.documentElement;
    root.classList.toggle('light', light);
    root.classList.toggle('dark', !light);
    root.dataset.theme = light ? 'light' : 'dark';
  }
  try { apply(localStorage.getItem(key)); } catch { apply(null); }
  window.addEventListener('storage', (event) => {
    if (event.storageArea === localStorage && (event.key === key || event.key === null)) {
      apply(event.newValue);
    }
  });
})();`;

export type Theme = "light" | "dark";

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** Follows the theme wherever it changes: this control, another tab or the bootstrap. */
export function watchTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

export function setTheme(theme: Theme): void {
  const root = document.documentElement;
  const light = theme === "light";
  root.classList.toggle("dark", !light);
  root.classList.toggle("light", light);
  root.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // The choice still applies to this document when storage is blocked.
  }
}

/**
 * The bootstrap's rule for screens that render without the root layout (the
 * global error boundary): the saved choice, or dark, the app's default.
 */
export function applyStoredTheme(): void {
  const root = document.documentElement;
  let saved: string | null | undefined;
  try {
    saved = localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    // Storage blocked: a choice made in this document lives only on the root.
    saved = root.dataset.theme;
  }
  const light = saved === "light";
  root.classList.toggle("light", light);
  root.classList.toggle("dark", !light);
  root.dataset.theme = light ? "light" : "dark";
}
