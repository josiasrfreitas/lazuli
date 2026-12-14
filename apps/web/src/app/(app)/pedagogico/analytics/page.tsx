import { redirect } from "next/navigation";

import { legacyAnalyticsHref } from "~/features/analytics/modules";

/** The former page lives on as its module of the single Analytics page (issue #365). */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<never> {
  redirect(legacyAnalyticsHref("/pedagogico/analytics", await searchParams));
}
