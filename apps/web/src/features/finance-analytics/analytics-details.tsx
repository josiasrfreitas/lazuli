import copyPt from "../../i18n/pt";
import { type ReactElement } from "react";
import { CatalogExportButton } from "~/components/catalog-export-button";
import type { Analytics } from "./chart-shared";
import { OverdueStudents } from "./overdue-students";
import { AgingChart, PaymentMethodsChart } from "./distribution-charts";

/*
 * The spreadsheets run the catalog items that mirror these panels' read (`finance.analytics`):
 * `atraso_por_faixa` returns `aging` (every year, as the panel says) and `meios_pagamento` with
 * the year as `ano` returns `methods` of that year. Both are held by the catalog parity tests.
 */
export function AnalyticsDetails({ data }: { data: Analytics }): ReactElement {
  return (
    <div className="space-y-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <AgingChart
          actions={
            <CatalogExportButton
              header
              request={{
                key: "atraso_por_faixa",
                input: {},
                title: copyPt.delayTime,
                chart: { category: "faixa", series: [{ column: "saldo", kind: "bar" }] },
              }}
            />
          }
          data={data}
        />
        <PaymentMethodsChart
          actions={
            <CatalogExportButton
              header
              request={{
                key: "meios_pagamento",
                input: { filters: { ano: String(data.year) } },
                title: copyPt.meansOfPayment,
                chart: null,
              }}
            />
          }
          data={data}
        />
      </div>
      <OverdueStudents />
    </div>
  );
}
