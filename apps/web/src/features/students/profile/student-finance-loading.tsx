import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { CircleCheck, Ellipsis, Plus, Tags } from "lucide-react";
import { Button, DataTable, InlineSkeleton, TableFilters, type DataTableColumn } from "@lazuli/ui";
import { FINANCE_INSTALLMENTS_PAGE_SIZE } from "@lazuli/validators";
import { FinanceOverviewLoading } from "./finance-overview-loading";
import styles from "./student-charges.module.css";

/** The headings of `chargeColumns`. */
const COLUMNS: DataTableColumn<{ id: string }>[] = [
  { id: "kind", header: copyPt.type, width: "medium", cell: () => null },
  { id: "due", header: copyPt.dueDate, width: "narrow", cell: () => null },
  { id: "amount", header: copyPt.amount, width: "narrow", numeric: true, cell: () => null },
  { id: "status", header: copyPt.status, width: "standard", cell: () => null },
  {
    id: "action",
    header: <span className="sr-only">{copyPt.actions}</span>,
    width: "medium",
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
      <InlineSkeleton shape="block" className="h-14 w-full" />
      <section className={styles.charges}>
        <div className={styles.header}>
          <div>
            <h2>{copyPt.charges}</h2>
            <p>{copyPt.chargesInOneTable}</p>
          </div>
          <div className={styles.tools}>
            <TableFilters
              fields={[
                {
                  id: "origins",
                  label: copyPt.type,
                  kind: "options",
                  icon: Tags,
                  promoted: true,
                  options: [],
                  selected: [],
                  onChange: ignore,
                  onClear: ignore,
                },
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
            <Button variant="ghost" size="sm">
              <Ellipsis aria-hidden="true" /> {copyPt.otherActions}
            </Button>
            <Button variant="secondary" size="sm">
              <Plus aria-hidden="true" /> {copyPt.newCharge}
            </Button>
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
