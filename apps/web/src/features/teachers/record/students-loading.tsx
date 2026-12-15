import type { ReactElement } from "react";
import { InlineSkeleton, TableSkeleton } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { StudentsFrame } from "./students-frame";
import styles from "./page.module.css";

const COLUMNS = 6;
const TEXT_COLUMNS = 2;
const ROWS = 10;
const NUMERIC = Array.from({ length: COLUMNS - TEXT_COLUMNS }, (__, index) => index + TEXT_COLUMNS);

/** The toolbar and the table in their final places. */
export function StudentsLoading(): ReactElement {
  return (
    <div
      className={styles.section}
      role="status"
      aria-busy="true"
      aria-label={copyPt.loadingStudentsOfTheTeacher}
    >
      <div className={styles.toolbar}>
        <div className={styles.search}>
          <InlineSkeleton shape="block" className="h-8 w-full" />
        </div>
        <InlineSkeleton shape="block" className="h-8 w-40" />
        <span className={styles.count}>
          <InlineSkeleton className="w-16" />
        </span>
        <InlineSkeleton shape="block" className="h-8 w-44" />
      </div>
      <StudentsFrame>
        <TableSkeleton columns={COLUMNS} rows={ROWS} numericColumns={NUMERIC} />
      </StudentsFrame>
    </div>
  );
}
