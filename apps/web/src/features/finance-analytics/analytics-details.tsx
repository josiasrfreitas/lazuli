import copyPt from "../../i18n/pt";
import { type ReactElement } from "react";
import { CatalogExportButton } from "~/components/catalog-export-button";
import { agingExport, methodsExport } from "../analytics/exports";
import type { Analytics } from "./chart-shared";
import { OverdueStudents } from "./overdue-students";
import { AgingChart, PaymentMethodsChart } from "./distribution-charts";

/*
 * The spreadsheets run the catalog items that mirror these panels' read (`finance.analytics`):
 * `atraso_por_faixa` returns `aging` (every year, as the panel says) and `meios_pagamento` with
 * the year as `ano` returns `methods` of that year. Both are held by the catalog parity tests.
 * While the panels still show another year, or after a failed refresh, the downloads wait.
 */
export function AnalyticsDetails({
  data,
  stale = false,
}: {
  data: Analytics;
  stale?: boolean;
}): ReactElement {
  return (
    <div className="space-y-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <AgingChart
          actions={
            <CatalogExportButton
              header
              label={copyPt.analyticsDownloadBands}
              request={agingExport()}
              stale={stale}
            />
          }
          data={data}
        />
        <PaymentMethodsChart
          actions={<CatalogExportButton header request={methodsExport(data.year)} stale={stale} />}
          data={data}
        />
      </div>
      <OverdueStudents />
    </div>
  );
}
