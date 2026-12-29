const INTERNAL_ORIGIN = "https://lazuli.invalid";

/** The page of this site an address points to, or null when it leads anywhere else. */
export function localPage(value: string | null | undefined): string | null {
  if (!value?.startsWith("/")) return null;
  let url: URL;
  try {
    url = new URL(value, INTERNAL_ORIGIN);
  } catch {
    return null;
  }
  // "/.//other.site" resolves to a path that a browser reads as another site.
  if (url.origin !== INTERNAL_ORIGIN || url.pathname.startsWith("//")) return null;
  if (url.pathname === "/perfil" || url.pathname.startsWith("/api/")) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
