import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { hasCapability } from "@lazuli/auth/capabilities";
import { AnalyticsPage } from "~/features/analytics/analytics-page";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { createPageCaller } from "~/lib/page-caller";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.analytics };

/**
 * The single Analytics page (issue #365), beside Início in the navigation: the existing analytics
 * of each module the profile may open (`features/analytics/modules.ts`). The former pages
 * redirect here with `?modulo=`. Opening Financeiro by address keeps the former page's server
 * read of the year, so its numbers arrive with the page.
 */
export default async function AnalyticsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const identity = await requirePageAccess("/analytics");
  const search = await searchParams;
  const today = toDateOnlySaoPaulo(new Date());
  const year = Number(typeof search.ano === "string" ? search.ano : today.split("-")[0]);
  const initialFinance =
    search.modulo === "financeiro" && hasCapability(identity.role, "revenue-totals")
      ? await createPageCaller(identity.email)
          .then((caller) => caller.finance.analytics({ year }))
          .then(
            (data) => ({ data, updatedAt: Date.now() }),
            (): undefined => {},
          )
      : undefined;
  return <AnalyticsPage initialFinance={initialFinance} personId={identity.id} today={today} />;
}
