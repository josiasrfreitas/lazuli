import { redirect } from "next/navigation";

import { legacyAnalyticsHref, type LegacyAnalyticsPage } from "./modules";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The page of a former analytics route: it sends the person to the route's module of the single
 * Analytics page, keeping the parameters it was opened with (issue #365).
 */
export function legacyRedirectPage(
  page: LegacyAnalyticsPage,
): (props: { searchParams: SearchParams }) => Promise<never> {
  return async function LegacyAnalyticsPage({ searchParams }) {
    redirect(legacyAnalyticsHref(page, await searchParams));
  };
}
