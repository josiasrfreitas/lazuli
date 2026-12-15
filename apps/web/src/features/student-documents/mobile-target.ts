import type { DocumentDefinition } from "./model";

const CUSTOM_KIND = /^custom_[\da-f-]{36}$/u;

/** The address of a phone session; with a target, the page opens on that attachment. */
export function mobileHash(token: string, target?: DocumentDefinition | null): string {
  return target
    ? `#${[token, target.id, target.title].map((part) => encodeURIComponent(part)).join("/")}`
    : `#${token}`;
}

/** Only a named extra attachment travels in the address: the others are listed on the page. */
export function readMobileHash(hash: string): {
  token: string;
  target: DocumentDefinition | null;
} {
  const [token = "", kind = "", title = ""] = hash.replace(/^#/u, "").split("/");
  try {
    const id = decodeURIComponent(kind);
    const name = decodeURIComponent(title).trim();
    return {
      token: decodeURIComponent(token),
      target:
        CUSTOM_KIND.test(id) && name
          ? { id: id as `custom_${string}`, title: name, detail: "", extracts: false }
          : null,
    };
  } catch {
    return { token, target: null };
  }
}
