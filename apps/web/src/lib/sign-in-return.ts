import { localPage } from "./local-page";

const SIGN_IN = "/login";
const HOME_AFTER_SIGN_IN = "/?entrada=1";
const NOT_A_DESTINATION = new Set(["/", SIGN_IN, "/cadastrar-senha", "/403"]);

/** The page someone asked for before signing in; null when it is just the home page. */
export function signInReturn(value: string | string[] | null | undefined): string | null {
  const page = typeof value === "string" ? localPage(value) : null;
  if (page === null || NOT_A_DESTINATION.has(page.split(/[?#]/u, 1)[0] ?? "")) return null;
  return page;
}

/** The login screen, remembering the page that asked for it. */
export function signInHref(requested: string | null | undefined): string {
  const page = signInReturn(requested);
  return page === null ? SIGN_IN : `${SIGN_IN}?${new URLSearchParams({ retorno: page })}`;
}

export function afterSignIn(returnTo: string | null): string {
  return returnTo ?? HOME_AFTER_SIGN_IN;
}

/**
 * The same destinations for the link sent by email. Better Auth refuses relative addresses with
 * characters such as ":" and decodes the address once more when the link is opened.
 */
export function emailedSignIn(
  returnTo: string | null,
  origin: string,
): { callbackURL: string; errorCallbackURL: string } {
  if (returnTo === null) return { callbackURL: HOME_AFTER_SIGN_IN, errorCallbackURL: SIGN_IN };
  const emailed = (page: string): string => `${origin}${page}`.replaceAll("%", "%25");
  return { callbackURL: emailed(returnTo), errorCallbackURL: emailed(signInHref(returnTo)) };
}
