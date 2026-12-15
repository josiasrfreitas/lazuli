import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Pencil, MoreHorizontal } from "lucide-react";
import { DetailHeader, Button, InlineSkeleton } from "@lazuli/ui";

import { HeaderFactsLoading } from "./record/header-facts";
import styles from "./record/page.module.css";

export function TeacherHeaderLoading(): ReactElement {
  return (
    <DetailHeader
      size="sm"
      aria-label={copyPt.loadingTeacher}
      aria-busy="true"
      leading={<InlineSkeleton className="size-10 shrink-0" />}
      title={<InlineSkeleton shape="block" className="h-6 w-48 max-w-full" />}
      metadata={
        <>
          <div className={styles.headerActions}>
            <InlineSkeleton shape="block" className="h-5 w-12" />
            <Button variant="ghost" size="icon-sm" aria-label={copyPt.editDetails} disabled>
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copyPt.moreActionsOfTheTeacher}
              disabled
            >
              <MoreHorizontal />
            </Button>
          </div>
          <HeaderFactsLoading />
        </>
      }
    />
  );
}
