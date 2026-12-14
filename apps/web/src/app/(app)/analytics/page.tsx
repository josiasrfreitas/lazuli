import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { AnalyticsPage } from "~/features/analytics/analytics-page";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.analytics };

/**
 * The central Analytics page (issue #365): fixed views over the read catalog, beside Início in the
 * navigation. Every administrative profile opens it; what each one sees is decided per item by the
 * catalog, not by this page.
 */
export default async function AnalyticsRoute(): Promise<ReactElement> {
  const identity = await requirePageAccess("/analytics");
  return <AnalyticsPage personId={identity.id} today={toDateOnlySaoPaulo(new Date())} />;
}
