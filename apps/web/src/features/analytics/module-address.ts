import type { AnalyticsModule } from "./modules";

/*
 * The address of a section inside the Analytics page (or the Início that holds it): `modulo` names
 * it and `meses` is the period of its charts. The period is remembered per section, so returning to
 * one, or opening Analytics from the menu, brings back where the person was.
 */

export const REMEMBERED_PARAMS = ["meses"] as const;
type RememberedParam = (typeof REMEMBERED_PARAMS)[number];
export type ModuleParams = { [Key in RememberedParam]?: string | undefined };

/** Every parameter that belongs to a section, with those the former modules had. */
export const MODULE_PARAMS: readonly string[] = [
  ...REMEMBERED_PARAMS,
  "secao",
  "periodo",
  "ano",
  "demo",
];

/** The remembered parameters present in an address. */
export function moduleParams(search: Pick<URLSearchParams, "get">): ModuleParams {
  const params: ModuleParams = {};
  for (const key of REMEMBERED_PARAMS) {
    const value = search.get(key);
    if (value) params[key] = value;
  }
  return params;
}

export function sameParams(first: ModuleParams, second: ModuleParams | undefined): boolean {
  return REMEMBERED_PARAMS.every((key) => first[key] === second?.[key]);
}

/**
 * `href` showing `module` with `params`: the same path and the page's own parameters, without
 * those of the module left.
 */
export function addressFor(
  href: string,
  { module, params }: { module: AnalyticsModule; params?: ModuleParams | undefined },
): string {
  const url = new URL(href);
  for (const key of MODULE_PARAMS) url.searchParams.delete(key);
  url.searchParams.set("modulo", module);
  for (const key of REMEMBERED_PARAMS) {
    const value = params?.[key];
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

/**
 * `href` with the module it shows written in, or null when it already names it. Written into the
 * current history entry before leaving it, so going back returns to that module.
 */
export function pinnedAddress(href: string, module: AnalyticsModule): string | null {
  const url = new URL(href);
  if (url.searchParams.get("modulo") === module) return null;
  url.searchParams.set("modulo", module);
  return url.toString();
}

type Memory = {
  href: string;
  search: Pick<URLSearchParams, "get">;
  module: AnalyticsModule;
  /** The module and its parameters as remembered. */
  remembered: AnalyticsModule | null;
  saved: ModuleParams | undefined;
  /** Whether this is the first look at the address since the page opened. */
  first: boolean;
  /**
   * The address was left by the person signed in before, untouched since: their module and
   * parameters, not a link this person followed.
   */
  inherited?: boolean;
};

const isEmpty = (params: ModuleParams | undefined): boolean =>
  Object.keys(params ?? {}).length === 0;

/** Analytics opened with none of the section's parameters. */
function restores({ search, saved, first }: Memory): boolean {
  return first && isEmpty(moduleParams(search)) && !isEmpty(saved);
}

/**
 * What keeping the address and the memory in step asks for: an address to write into the current
 * entry (the remembered parameters on arrival, or the module shown when the address names one
 * this profile cannot open), and the parameters to remember, if they changed.
 */
export function memoryStep(memory: Memory): {
  replace: string | null;
  remember: ModuleParams | null;
} {
  const { href, search, module, remembered, saved } = memory;
  // Nothing of the previous person's address is remembered for this one: it is replaced by theirs.
  if (memory.inherited)
    return { replace: addressFor(href, { module, params: saved }), remember: null };
  if (restores(memory))
    return { replace: addressFor(href, { module, params: saved }), remember: null };
  const requested = search.get("modulo");
  // An address naming a module this profile cannot open: its parameters belong to that module.
  if (requested && requested !== module)
    return { replace: addressFor(href, { module }), remember: null };
  const params = moduleParams(search);
  const changed = remembered !== module || !sameParams(params, saved);
  return { replace: null, remember: changed ? params : null };
}
