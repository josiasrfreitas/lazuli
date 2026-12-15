import type { ReactElement } from "react";
import copyPt from "../../../i18n/pt";
import { ClassRoomLoading } from "./class-room";
import { ClassSelectorLoading } from "./class-selector";
import styles from "./page.module.css";

export function ClassesLoading(): ReactElement {
  return (
    <div
      className={styles.section}
      role="status"
      aria-busy="true"
      aria-label={copyPt.loadingClasses}
    >
      <ClassSelectorLoading />
      <ClassRoomLoading />
    </div>
  );
}
