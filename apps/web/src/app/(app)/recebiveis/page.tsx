import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { financeInstallmentsPaginationPolicy } from "@lazuli/validators";

import { normalizeFilters, queryInput } from "~/features/installments/filters";
import { InstallmentsPage } from "~/features/installments/installments-page";
import { requirePageAccess } from "~/lib/require-access";
import { createPageCaller } from "~/lib/page-caller";

export const metadata: Metadata = { title: copyPt.receivables };

export default async function RecebiveisRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const identity = await requirePageAccess("/recebiveis");
  if (Object.keys(await searchParams).length > 0) return <InstallmentsPage />;

  const caller = await createPageCaller(identity.email);
  const initial = await caller.finance
    .installments(
      queryInput(
        normalizeFilters(
          {
            status: null,
            search: null,
            situations: null,
            origins: null,
            dueFrom: null,
            dueTo: null,
            amountFrom: null,
            amountTo: null,
          },
          { page: 1, pageSize: financeInstallmentsPaginationPolicy.defaultPageSize },
        ),
      ),
    )
    .then(
      (data) => ({ data, updatedAt: Date.now() }),
      (): undefined => undefined,
    );
  return <InstallmentsPage initial={initial} />;
}
