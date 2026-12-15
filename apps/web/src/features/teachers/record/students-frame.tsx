import type { ReactElement, ReactNode } from "react";
import { Table, TableBody, TableContainer, TableHead, TableHeader, TableRow } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import copyPt from "../../../i18n/pt";
import type { Sorting, StudentOrder } from "./student-model";
import styles from "./students-table.module.css";

const HEADINGS: readonly { order: StudentOrder; label: string }[] = [
  { order: "score", label: copyPt.analyticsScoreColumn },
  { order: "grades", label: copyPt.average },
  { order: "absence", label: copyPt.absences },
  { order: "pending", label: copyPt.openIncidents },
];

/** The headings and the column widths, shared by the table and its skeleton. */
export function StudentsFrame({
  sorting,
  onSort,
  single = false,
  children,
}: {
  sorting?: Sorting;
  onSort?: (order: StudentOrder) => void;
  /** Names share their column with the class. */
  single?: boolean;
  children: ReactNode;
}): ReactElement {
  const heading = (
    order: StudentOrder,
  ): { onSort?: () => void; sortDirection?: "ascending" | "descending" } => ({
    ...(onSort ? { onSort: () => onSort(order) } : {}),
    ...(sorting?.order === order
      ? { sortDirection: sorting.descending ? "descending" : "ascending" }
      : {}),
  });
  return (
    <div className={cn(styles.frame, motion.rows)} data-single={single || undefined}>
      <TableContainer>
        <Table aria-label={copyPt.students} density="compact">
          <TableHeader>
            <TableRow interactive={false}>
              <TableHead {...heading("name")}>{copyPt.student}</TableHead>
              <TableHead>{copyPt.whatToLookAt}</TableHead>
              {HEADINGS.map(({ order, label }) => (
                <TableHead key={order} numeric {...heading(order)}>
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>{children}</TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}
