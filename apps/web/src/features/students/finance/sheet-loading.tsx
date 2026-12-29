import type { ReactElement } from "react";
import { DialogTitle, InlineSkeleton } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import styles from "./sheet.module.css";

const LINES = 10;
/** The sheet while what goes in it is on its way. */
export function SheetLoading({ title = copyPt.enrollment }: { title?: string }): ReactElement {
  return (
    <div aria-busy className={styles.sheet}>
      <div className={styles.rail}>
        <header>
          <DialogTitle>{title}</DialogTitle>
        </header>
        <div className={styles.conditions}>
          {Array.from({ length: LINES / 2 }, (_item, index) => (
            <InlineSkeleton className="h-8 w-full" key={index} shape="block" />
          ))}
        </div>
      </div>
      <div className={styles.stage}>
        <div className="grid flex-1 content-start gap-3 p-4">
          {Array.from({ length: LINES }, (_item, index) => (
            <InlineSkeleton className="h-6 w-full" key={index} shape="block" />
          ))}
        </div>
      </div>
    </div>
  );
}
