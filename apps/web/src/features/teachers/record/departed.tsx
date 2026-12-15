import type { ReactElement } from "react";
import { Info } from "lucide-react";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { dateLabel } from "../format";
import { ClassHistory } from "./class-history";
import styles from "./page.module.css";

/** What is left to see after the departure, instead of cards full of dashes. */
export function Departed({
  id,
  back,
  departure,
}: {
  id: string;
  back: string;
  departure: Date;
}): ReactElement {
  return (
    <div className={styles.section}>
      <p className={cn(styles.notice, motion.enter)}>
        <Info aria-hidden="true" />{" "}
        {formatMessage(copyPt.formatTeacherLeftOn, dateLabel(departure))}
      </p>
      <ClassHistory id={id} back={back} startOpen />
    </div>
  );
}
