import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { CircleCheck, Ellipsis } from "lucide-react";
import { Button, DataTable, TableFilters, type DataTableColumn } from "@lazuli/ui";
import { FINANCE_INSTALLMENTS_PAGE_SIZE } from "@lazuli/validators";
import { FinanceOverviewLoading } from "./finance-overview-loading";
import styles from "./finance-overview.module.css";

/** The headings `financeColumns` shows before any situation is chosen. */
const COLUMNS: DataTableColumn<{ id: string }>[] = [
  { id: "kind", header: copyPt.type, width: "standard", cell: () => null },
  { id: "due", header: copyPt.dueDate, width: "medium", cell: () => null },
  { id: "amount", header: copyPt.nominalValue, width: "standard", numeric: true, cell: () => null },
  { id: "paid", header: copyPt.valuePaid, width: "standard", numeric: true, cell: () => null },
  { id: "status", header: copyPt.status, width: "standard", cell: () => null },
  {
    id: "action",
    header: <span className="sr-only">{copyPt.actions}</span>,
    width: "wide",
    cell: () => null,
  },
];

function ignore(): void {
  /* The section's code is still loading; nothing to do yet. */
}

/** Stands in while the section's code loads, so it takes over without redrawing the page. */
export function StudentFinanceLoading(): ReactElement {
  return (
    <div className="grid min-w-0 gap-6" inert>
      <FinanceOverviewLoading />
      <section className={`${styles.charges} grid min-w-0 gap-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-(length:--lz-text-h3) leading-7 font-semibold text-heading">
              {copyPt.charges}
            </h2>
            <p className="mt-1 text-caption text-muted-foreground">
              {copyPt.theStudentsPersonalitiesMaterialAndOtherCharges}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <Button variant="secondary" size="sm">
              <Ellipsis aria-hidden="true" /> {copyPt.otherActions}
            </Button>
            <TableFilters
              fields={[
                {
                  id: "situations",
                  label: copyPt.status,
                  kind: "options",
                  icon: CircleCheck,
                  promoted: true,
                  options: [],
                  selected: [],
                  onChange: ignore,
                  onClear: ignore,
                },
              ]}
              onClearAll={ignore}
            />
          </div>
        </div>
        <DataTable
          label={copyPt.studentsCollections}
          columns={COLUMNS}
          state={{ kind: "loading" }}
          loadingLines={2}
          onRetry={ignore}
          errorTitle=""
          empty={{ title: "", description: "" }}
          pagination={{
            page: 1,
            pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
            onPageChange: ignore,
            itemLabel: { singular: copyPt.charge2, plural: copyPt.charges2 },
            loading: true,
          }}
        />
      </section>
    </div>
  );
}
