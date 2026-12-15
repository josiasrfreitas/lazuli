import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { AnalyticsPage } from "~/features/analytics/analytics-page";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.analytics };

/**
 * The single Analytics page (issue #365), beside Início in the navigation: the existing analytics
 * of each module the profile may open (`features/analytics/modules.ts`). The former pages
 * redirect here with `?modulo=`.
 */
export default async function AnalyticsRoute(): Promise<ReactElement> {
  const identity = await requirePageAccess("/analytics");
  return <AnalyticsPage personId={identity.id} today={toDateOnlySaoPaulo(new Date())} />;
}
